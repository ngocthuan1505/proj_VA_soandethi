<?php
// Dùng trên Moodle QA riêng: nhập đề mẫu vào ngân hàng rồi thực hiện một lượt làm bài.
define('CLI_SCRIPT', true);
if ($argc < 2 || $argc > 3) {fwrite(STDERR, "Cần thư mục Moodle QA và tùy chọn tệp XML kiểm chấm theo bậc.\n"); exit(2);}
require $argv[1] . '/config.php';
require_once $CFG->libdir . '/questionlib.php';
require_once $CFG->dirroot . '/question/format/xml/format.php';
require_once $CFG->dirroot . '/question/engine/lib.php';
require_once $CFG->dirroot . '/course/lib.php';
function verify($condition, $message) {
    if (!$condition) { throw new RuntimeException($message); }
}
verify(str_starts_with($CFG->wwwroot, 'http://127.0.0.1:'), 'Chỉ chạy trên Moodle QA cục bộ');
\core\session\manager::set_user(get_admin());
$course = create_course((object) [
    'shortname' => 'BE11-' . bin2hex(random_bytes(5)),
    'fullname' => 'Đối chiếu xuất Moodle từ Soạn đề thi',
    'category' => $DB->get_field('course_categories', 'id', [], IGNORE_MULTIPLE)
]);
$context = context_course::instance($course->id);
$PAGE->set_course($course);
$PAGE->set_url('/question/edit.php', ['courseid' => $course->id]);
$category = question_make_default_categories([$context]);
$file = $argv[2] ?? __DIR__ . '/de-bon-dang.xml';
$format = new qformat_xml();
$format->setCategory($category);
$format->setContexts([$context]);
$format->setCourse($course);
$format->setFilename($file);
$format->setRealfilename(basename($file));
$format->setMatchgrades('error');
$format->setCatfromfile(false);
$format->setContextfromfile(false);
$format->setStoponerror(true);
$format->set_display_progress(false);
verify($format->importpreprocess() && $format->importprocess() && $format->importpostprocess(), 'Moodle từ chối XML');
if ($argc === 3) {
    verify(count($format->questionids) === 1, 'Mẫu phải có một câu chấm theo bậc');
    $q = question_bank::load_question($format->questionids[0]);
    verify($q->get_type_name() === 'multichoice' && count($q->answers) === 16 && $q->defaultmark == 1, 'Sai dạng, điểm hoặc số tổ hợp');
    $usage = question_engine::make_questions_usage_by_activity('core_question_preview', $context);
    $usage->set_preferred_behaviour('deferredfeedback');
    $slot = $usage->add_question($q);
    $usage->start_all_questions();
    $q = $usage->get_question($slot);
    $scores = [];
    $key = ['Đúng', 'Sai', 'Đúng', 'Sai'];
    $scale = [0, 0.1, 0.25, 0.5, 1];
    foreach ($q->get_order($usage->get_question_attempt($slot)) as $index => $id) {
        $label = trim(strip_tags($q->answers[$id]->answer));
        $choices = explode(' · ', $label);
        verify(count($choices) === 4 && !array_diff($choices, ['Đúng','Sai']), 'Sai nhãn tổ hợp');
        $matches = count(array_intersect_assoc($choices, $key));
        $score = (float)$q->grade_response(['answer' => $index])[0];
        verify(abs($score - $scale[$matches]) < 0.00001, "Sai điểm cho $label");
        $scores[$label] = $score;
    }
    verify(count($scores) === 16, 'Thiếu tổ hợp');
    echo json_encode(['moodle' => $CFG->release, 'scores' => $scores], JSON_UNESCAPED_UNICODE|JSON_PRETTY_PRINT);
    exit(0);
}
verify(count($format->questionids) === 4, 'Số câu nhập sai');
$expected = ['multichoice' => 0.25, 'match' => 1, 'shortanswer' => 0.5, 'essay' => 2.5];
$usage = question_engine::make_questions_usage_by_activity('core_question_preview', $context);
$usage->set_preferred_behaviour('deferredfeedback');
$report = [];
foreach ($format->questionids as $id) {
    $q = question_bank::load_question($id);
    $type = $q->get_type_name();
    verify(isset($expected[$type]) && abs($q->defaultmark - $expected[$type]) < 0.00001, "Sai dạng hoặc điểm: $type");
    unset($expected[$type]);
    $slot = $usage->add_question($q);
    $report[$slot] = ['type' => $type, 'points' => (float)$q->defaultmark];
}
$usage->start_all_questions();
$options = new question_display_options();
$options->generalfeedback = question_display_options::HIDDEN;
$options->rightanswer = question_display_options::HIDDEN;
$options->feedback = question_display_options::HIDDEN;
foreach ($usage->get_slots() as $slot) {
    $q = $usage->get_question($slot);
    $type = $q->get_type_name();
    $html = $usage->render_question($slot, $options, $slot);
    verify(str_contains($html, 'class="formulation'), "Thiếu giao diện học sinh: $type");
    verify(!str_contains($html, 'Hướng dẫn chấm và barem điểm'), "Lộ barem: $type");
    if ($type === 'multichoice') {
        verify(str_contains($html, 'Tung độ đỉnh') && str_contains($html, '\\frac'), 'Thiếu ngữ liệu hoặc công thức');
        $response = $q->get_correct_response();
        verify(abs($q->grade_response($response)[0] - 1) < 0.00001, 'Sai khóa trắc nghiệm');
    } elseif ($type === 'match') {
        verify(count($q->stems) === 4 && count($q->choices) === 2, 'Sai số mệnh đề hoặc lựa chọn');
        $answers = array_values(array_map(fn($choice) => $q->choices[$choice], $q->right));
        verify($answers === ['Đúng', 'Sai', 'Đúng', 'Sai'], 'Đảo khóa Đúng/Sai');
        $correct = $q->get_correct_response();
        verify($q->grade_response($correct)[0] == 1, 'Sai điểm tối đa Đúng/Sai');
        $first = array_key_first($correct);
        $correct[$first] = $correct[$first] == 1 ? 2 : 1;
        verify($q->grade_response($correct)[0] == 0.75, 'Sai điểm khi đúng 3/4 ý');
        verify(substr_count($html, '<select') === 4, 'Thiếu ô làm bài Đúng/Sai');
        $report[$slot]['threeOfFour'] = 0.75;
    } elseif ($type === 'shortanswer') {
        foreach (['1,5', '1.5', '3/2'] as $answer) {
            verify($q->grade_response(['answer' => $answer])[0] == 1, "Sai khóa $answer");
        }
        verify($q->grade_response(['answer' => '0'])[0] == 0, 'Chấm đúng đáp án sai');
    } else {
        verify(str_contains($q->graderinfo, 'Hướng dẫn chấm và barem điểm'), 'Thiếu barem người chấm');
    }
}
echo json_encode(['moodle' => $CFG->release, 'questions' => array_values($report),
    'total' => array_sum(array_column($report, 'points'))], JSON_UNESCAPED_UNICODE|JSON_PRETTY_PRINT);
