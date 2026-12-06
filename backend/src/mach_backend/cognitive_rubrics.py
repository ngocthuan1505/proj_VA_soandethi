"""Rubric nhận thức theo môn học, kiểm câu cùng động từ khác mức và barem tự luận mở (BE04)."""

from __future__ import annotations

import copy
import re
import unicodedata
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any, Literal

from mach_backend.ai_contract import AIError, normalize_question_type

LEVEL_NAMES_4: tuple[str, str, str, str] = (
    "Nhận biết",
    "Thông hiểu",
    "Vận dụng",
    "Vận dụng cao",
)
LEVEL_NAMES_3: tuple[str, str, str] = (
    "Nhận biết",
    "Thông hiểu",
    "Vận dụng",
)

DEFAULT_ALTERNATIVE_REASONING_CRITERIA = (
    "Chấp nhận cách lập luận hoặc cách giải khác với đáp án mẫu nếu đúng kiến thức, "
    "lô-gic chặt chẽ và có dẫn chứng/căn cứ phù hợp yêu cầu đề bài."
)


@dataclass(frozen=True)
class BoundaryExample:
    verb: str
    lower_level: int
    lower_example: str
    higher_level: int
    higher_example: str
    distinction: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "verb": self.verb,
            "lowerLevel": self.lower_level,
            "lowerLevelName": LEVEL_NAMES_4[self.lower_level],
            "lowerExample": self.lower_example,
            "higherLevel": self.higher_level,
            "higherLevelName": LEVEL_NAMES_4[self.higher_level],
            "higherExample": self.higher_example,
            "distinction": self.distinction,
        }


@dataclass(frozen=True)
class CognitiveLevelRubric:
    level: int
    name: str
    scale3_name: str
    learning_outcome: str
    reasoning_operations: tuple[str, ...]
    min_reasoning_steps: int
    max_typical_steps: int
    boundary_examples: tuple[BoundaryExample, ...]

    def to_dict(self) -> dict[str, Any]:
        return {
            "level": self.level,
            "name": self.name,
            "scale3Name": self.scale3_name,
            "learningOutcome": self.learning_outcome,
            "reasoningOperations": list(self.reasoning_operations),
            "minReasoningSteps": self.min_reasoning_steps,
            "maxTypicalSteps": self.max_typical_steps,
            "boundaryExamples": [ex.to_dict() for ex in self.boundary_examples],
        }


@dataclass(frozen=True)
class SubjectCognitiveRubric:
    subject_key: str
    subject_name: str
    aliases: tuple[str, ...]
    levels: tuple[CognitiveLevelRubric, ...]

    def to_dict(self, *, scale: Literal[3, 4] = 4) -> dict[str, Any]:
        if scale == 3:
            nb, th, vd, vdc = self.levels
            merged_vd = {
                "level": 2,
                "name": "Vận dụng",
                "scale3Name": "Vận dụng",
                "sourceLevels": [2, 3],
                "learningOutcome": (
                    f"{vd.learning_outcome} (Mở rộng nâng cao: {vdc.learning_outcome})"
                ),
                "reasoningOperations": list(
                    dict.fromkeys((*vd.reasoning_operations, *vdc.reasoning_operations))
                ),
                "minReasoningSteps": vd.min_reasoning_steps,
                "maxTypicalSteps": vdc.max_typical_steps,
                "boundaryExamples": [
                    ex.to_dict() for ex in (*vd.boundary_examples, *vdc.boundary_examples)
                ],
            }
            return {
                "subjectKey": self.subject_key,
                "subjectName": self.subject_name,
                "scale": 3,
                "levels": [nb.to_dict(), th.to_dict(), merged_vd],
            }
        return {
            "subjectKey": self.subject_key,
            "subjectName": self.subject_name,
            "scale": 4,
            "levels": [lv.to_dict() for lv in self.levels],
        }


def _make_subject_rubric(
    key: str,
    name: str,
    aliases: tuple[str, ...],
    outcomes: tuple[str, str, str, str],
    operations: tuple[tuple[str, ...], tuple[str, ...], tuple[str, ...], tuple[str, ...]],
    min_steps: tuple[int, int, int, int],
    max_steps: tuple[int, int, int, int],
    examples: tuple[
        tuple[BoundaryExample, ...],
        tuple[BoundaryExample, ...],
        tuple[BoundaryExample, ...],
        tuple[BoundaryExample, ...],
    ],
) -> SubjectCognitiveRubric:
    scale3_names = ("Nhận biết", "Thông hiểu", "Vận dụng", "Vận dụng")
    levels = tuple(
        CognitiveLevelRubric(
            level=idx,
            name=LEVEL_NAMES_4[idx],
            scale3_name=scale3_names[idx],
            learning_outcome=outcomes[idx],
            reasoning_operations=operations[idx],
            min_reasoning_steps=min_steps[idx],
            max_typical_steps=max_steps[idx],
            boundary_examples=examples[idx],
        )
        for idx in range(4)
    )
    return SubjectCognitiveRubric(
        subject_key=key,
        subject_name=name,
        aliases=aliases,
        levels=levels,
    )


SUBJECT_COGNITIVE_RUBRICS: dict[str, SubjectCognitiveRubric] = {
    "toan": _make_subject_rubric(
        "toan",
        "Toán",
        ("toan", "toan hoc", "math", "mathematics"),
        (
            (
                "Nhận diện đúng khái niệm, công thức, tính chất cơ bản hoặc thực hiện phép tính "
                "một bước trực tiếp."
            ),
            (
                "Biến đổi biểu thức quen thuộc, giải thích mối liên hệ giữa các đại lượng hoặc "
                "phối hợp hai bước cơ bản."
            ),
            (
                "Mô hình hóa bài toán thực tiễn, kết hợp nhiều định lí/phép biến đổi để tính "
                "toán và lựa chọn phương án."
            ),
            (
                "Giải bài toán không mẫu mực chứa tham số, tối ưu có ràng buộc hoặc chứng minh "
                "tổng quát nhiều bước."
            ),
        ),
        (
            ("Nhận diện công thức/định nghĩa trực tiếp", "Thay số một bước"),
            ("Biến đổi tương đương quen thuộc", "Giải thích quan hệ giữa các yếu tố toán học"),
            ("Mô hình hóa ngữ cảnh thực tiễn", "Phối hợp nhiều bước suy luận và kết luận"),
            (
                "Biện luận tham số/tối ưu có ràng buộc",
                "Chứng minh bất đẳng thức hoặc tổng quát hóa",
            ),
        ),
        (1, 2, 3, 4),
        (1, 2, 4, 6),
        (
            (
                BoundaryExample(
                    verb="Tính",
                    lower_level=0,
                    lower_example="Tính đạo hàm của hàm số $y = x^3$ tại $x = 1$.",
                    higher_level=2,
                    higher_example=(
                        "Một doanh nghiệp sản xuất theo hàm chi phí thực tế; tính mức sản lượng "
                        "để tối ưu chi phí và so sánh hai phương án bán hàng."
                    ),
                    distinction=(
                        "Cùng động từ 'Tính', nhưng câu Nhận biết chỉ áp dụng trực tiếp 1 "
                        "công thức, "
                        "còn câu Vận dụng phải lập mô hình, tìm cực trị và ra quyết định."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="So sánh",
                    lower_level=0,
                    lower_example="So sánh hai phân số $\\frac{2}{3}$ và $\\frac{5}{6}$.",
                    higher_level=1,
                    higher_example=(
                        "So sánh sự biến thiên của hai hàm số bậc hai dựa trên đỉnh parabol "
                        "và hệ số $a$."
                    ),
                    distinction=(
                        "Thông hiểu đòi hỏi phân tích tính chất hàm số trước khi đối chiếu, "
                        "không chỉ quy đồng một bước."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Giải thích",
                    lower_level=1,
                    lower_example=(
                        "Giải thích vì sao hàm số $y = \\frac{1}{x-2}$ không xác định tại $x = 2$."
                    ),
                    higher_level=2,
                    higher_example=(
                        "Giải thích sự chênh lệch tiền lãi giữa hai gói gửi tiết kiệm thực tế "
                        "sau 4 năm và đề xuất phương án tối ưu."
                    ),
                    distinction=(
                        "Câu Vận dụng phải tính toán đa bước trong tình huống thực tiễn rồi "
                        "mới biện luận."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Tính",
                    lower_level=2,
                    lower_example=(
                        "Tính thể tích khối chóp khi biết diện tích đáy và chiều cao qua 2 bước "
                        "dựng hình."
                    ),
                    higher_level=3,
                    higher_example=(
                        "Tìm tham số $m$ và tính giá trị nhỏ nhất của biểu thức $P$ với ràng buộc "
                        "hình học động nghiệm đúng với mọi vị trí điểm $M$."
                    ),
                    distinction=(
                        "Vận dụng cao yêu cầu biện luận tham số/ràng buộc không mẫu mực và "
                        "chứng minh dấu bằng."
                    ),
                ),
            ),
        ),
    ),
    "ngu_van": _make_subject_rubric(
        "ngu_van",
        "Ngữ văn",
        ("ngu van", "van", "van hoc", "literature"),
        (
            (
                "Nhận biết đúng phương thức biểu đạt, thể thơ, nhân vật, chi tiết tường minh "
                "hoặc biện pháp tu từ trong văn bản."
            ),
            (
                "Hiểu và lí giải ý nghĩa chi tiết, tác dụng biện pháp tu từ hoặc thông điệp "
                "chính từ văn bản đã cho."
            ),
            (
                "Phân tích, so sánh văn bản/ngữ liệu mới và viết đoạn/bài nghị luận trình bày "
                "quan điểm có dẫn chứng."
            ),
            (
                "Đánh giá phản biện đa chiều, đối chiếu liên văn bản ngoài SGK và tạo lập lập "
                "luận sáng tạo có chiều sâu."
            ),
        ),
        (
            ("Xác định chi tiết tường minh", "Gọi tên thể loại/biện pháp tu từ"),
            ("Diễn giải ý nghĩa hình ảnh", "Nêu tác dụng nghệ thuật gắn ngữ cảnh"),
            ("Phân tích ngữ liệu mới có dẫn chứng", "Liên hệ thực tiễn và trình bày quan điểm"),
            ("So sánh liên văn bản nhiều lớp", "Phản biện và đánh giá giá trị tư tưởng"),
        ),
        (1, 2, 3, 4),
        (1, 2, 4, 6),
        (
            (
                BoundaryExample(
                    verb="Nêu",
                    lower_level=0,
                    lower_example="Nêu tên biện pháp tu từ được sử dụng trong câu thơ đầu.",
                    higher_level=2,
                    higher_example=(
                        "Nêu quan điểm cá nhân về thông điệp của ngữ liệu ngoài SGK và chứng minh "
                        "bằng hai dẫn chứng thực tế."
                    ),
                    distinction=(
                        "Cùng động từ 'Nêu', câu Nhận biết chỉ gọi tên kiến thức trực tiếp; "
                        "câu Vận dụng yêu cầu lập luận và dẫn chứng."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Giải thích",
                    lower_level=0,
                    lower_example="Giải thích nghĩa gốc của từ 'ẩn dụ' theo định nghĩa SGK.",
                    higher_level=1,
                    higher_example=(
                        "Giải thích tác dụng của hình ảnh ẩn dụ trong việc thể hiện tâm trạng "
                        "nhân vật."
                    ),
                    distinction=(
                        "Thông hiểu phải gắn nghĩa biểu trưng vào ngữ cảnh cụ thể của đoạn trích."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="So sánh",
                    lower_level=1,
                    lower_example=(
                        "So sánh hoàn cảnh xuất hiện của hai chi tiết trong cùng đoạn trích."
                    ),
                    higher_level=2,
                    higher_example=(
                        "So sánh cách khắc họa nhân vật giữa hai văn bản ngoài SGK để rút ra "
                        "thông điệp chung về trách nhiệm công dân."
                    ),
                    distinction=(
                        "Câu Vận dụng yêu cầu kết nối hai ngữ liệu mới và khái quát thành "
                        "luận điểm riêng."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Phân tích",
                    lower_level=2,
                    lower_example="Phân tích diễn biến tâm lí nhân vật qua một đoạn trích mới.",
                    higher_level=3,
                    higher_example=(
                        "Phân tích xung đột giá trị trong văn bản và phản biện quan điểm "
                        "trái chiều "
                        "bằng lập luận đa nguồn."
                    ),
                    distinction=(
                        "Vận dụng cao đòi hỏi đánh giá phản biện, đối thoại quan điểm và tư "
                        "duy khái quát."
                    ),
                ),
            ),
        ),
    ),
    "tieng_anh": _make_subject_rubric(
        "tieng_anh",
        "Tiếng Anh",
        ("tieng anh", "anh", "anh van", "english"),
        (
            (
                "Nhận diện từ vựng, phát âm, cấu trúc ngữ pháp cơ bản hoặc thông tin tường minh "
                "trong đoạn văn ngắn."
            ),
            (
                "Hiểu nghĩa trong ngữ cảnh, suy ra thông tin đồng nghĩa/paraphrase hoặc chọn "
                "cấu trúc phù hợp tình huống quen thuộc."
            ),
            (
                "Chuyển đổi cấu trúc phức hợp, đọc hiểu suy luận đa chi tiết hoặc viết đoạn văn "
                "giải quyết tình huống giao tiếp mới."
            ),
            (
                "Đánh giá sắc thái lập luận, viết bài luận phản biện có luận điểm chặt chẽ và "
                "diễn đạt tự nhiên trong bối cảnh mới."
            ),
        ),
        (
            ("Nhận diện quy tắc phát âm/ngữ pháp", "Tìm thông tin tường minh"),
            ("Diễn giải đồng nghĩa (paraphrase)", "Hiểu quan hệ logic câu"),
            ("Suy luận ngữ cảnh đa chi tiết", "Tạo lập văn bản theo tình huống thực tế"),
            ("Lập luận phản biện bằng tiếng Anh", "Tổng hợp và đánh giá quan điểm"),
        ),
        (1, 2, 3, 4),
        (1, 2, 4, 5),
        (
            (
                BoundaryExample(
                    verb="Xác định",
                    lower_level=0,
                    lower_example="Xác định từ có phần gạch chân phát âm khác các từ còn lại.",
                    higher_level=2,
                    higher_example=(
                        "Xác định thái độ hàm ẩn của tác giả từ hai đoạn đối lập và giải thích "
                        "căn cứ."
                    ),
                    distinction=(
                        "Câu Vận dụng yêu cầu suy luận hàm ý thay vì nhận diện quy tắc đơn lẻ."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Giải thích",
                    lower_level=1,
                    lower_example=(
                        "Giải thích vì sao câu dùng thì hiện tại hoàn thành dựa trên trạng từ "
                        "'since'."
                    ),
                    higher_level=2,
                    higher_example=(
                        "Giải thích lựa chọn giải pháp xanh trong tình huống trường học bằng "
                        "đoạn viết 120 từ."
                    ),
                    distinction=(
                        "Vận dụng đòi hỏi tổ chức lập luận bằng ngoại ngữ trong bối cảnh giao "
                        "tiếp mới."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Viết",
                    lower_level=1,
                    lower_example="Viết lại câu sử dụng cấu trúc câu bị động quen thuộc.",
                    higher_level=2,
                    higher_example=(
                        "Viết email đề xuất kế hoạch tình nguyện đáp ứng 3 yêu cầu thực tế cho "
                        "ban tổ chức."
                    ),
                    distinction=(
                        "Viết lại 1 cấu trúc là Thông hiểu; viết đáp ứng nhiều ràng buộc giao "
                        "tiếp là Vận dụng."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Đánh giá",
                    lower_level=2,
                    lower_example="Đánh giá ưu điểm của việc học trực tuyến với hai lí do cụ thể.",
                    higher_level=3,
                    higher_example=(
                        "Đánh giá cả mặt tích cực lẫn hệ lụy của AI trong giáo dục và phản biện "
                        "một quan điểm trái chiều bằng dẫn chứng thuyết phục."
                    ),
                    distinction="Vận dụng cao đòi hỏi cân nhắc đa chiều và phản biện chặt chẽ.",
                ),
            ),
        ),
    ),
    "khtn": _make_subject_rubric(
        "khtn",
        "Khoa học tự nhiên",
        ("khoa hoc tu nhien", "khtn", "natural science"),
        (
            "Nhận biết khái niệm, dụng cụ, đại lượng, đơn vị đo hoặc hiện tượng tự nhiên cơ bản.",
            (
                "Giải thích nguyên nhân hiện tượng quen thuộc, đọc hiểu bảng/đồ thị và tính "
                "toán một đến hai bước đơn giản."
            ),
            (
                "Vận dụng kiến thức liên môn Lí–Hóa–Sinh giải thích tình huống đời sống, xử lí "
                "số liệu thí nghiệm và đề xuất biện pháp."
            ),
            (
                "Thiết kế phương án thí nghiệm kiểm chứng, phân tích biến nhiễu và đề xuất giải "
                "pháp tối ưu cho vấn đề thực tiễn phức hợp."
            ),
        ),
        (
            ("Gọi tên hiện tượng/dụng cụ/đơn vị", "Đọc số liệu trực tiếp"),
            ("Giải thích cơ chế quen thuộc", "Liên kết bảng số liệu với quy luật"),
            ("Giải thích hiện tượng đời sống đa yếu tố", "Đề xuất biện pháp an toàn/kỹ thuật"),
            ("Thiết kế thí nghiệm đối chứng", "Đánh giá sai số và giả thuyết khoa học"),
        ),
        (1, 2, 3, 4),
        (1, 2, 4, 5),
        (
            (
                BoundaryExample(
                    verb="Giải thích",
                    lower_level=0,
                    lower_example=(
                        "Giải thích ký hiệu đơn vị N (Newton) là đơn vị đo đại lượng nào."
                    ),
                    higher_level=2,
                    higher_example=(
                        "Giải thích hiện tượng đọng sương trên kính xe khi trời mưa và đề xuất "
                        "2 biện pháp khắc phục dựa trên sự ngưng tụ và đối lưu."
                    ),
                    distinction=(
                        "Nhận biết chỉ nhắc ký hiệu; Vận dụng liên kết nhiều quy luật vào tình "
                        "huống thực tế."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="So sánh",
                    lower_level=1,
                    lower_example=(
                        "So sánh đặc điểm biến đổi vật lí và biến đổi hóa học qua 2 tiêu chí cơ "
                        "bản."
                    ),
                    higher_level=2,
                    higher_example=(
                        "So sánh hiệu quả hai phương pháp bảo quản thực phẩm từ bảng số "
                        "liệu thí nghiệm "
                        "và chọn phương án phù hợp cho khí hậu nóng ẩm."
                    ),
                    distinction="Vận dụng phải đọc số liệu mới và đưa ra quyết định thực tiễn.",
                ),
            ),
            (
                BoundaryExample(
                    verb="Tính",
                    lower_level=1,
                    lower_example=(
                        "Tính khối lượng riêng khi biết khối lượng và thể tích theo công thức "
                        "chuẩn."
                    ),
                    higher_level=2,
                    higher_example=(
                        "Tính nồng độ dung dịch sau khi pha trộn hai mẫu thực tế và kiểm "
                        "tra xem có "
                        "đạt ngưỡng an toàn sinh học hay không."
                    ),
                    distinction="Vận dụng nối bước tính toán với kiểm định ngưỡng thực tiễn.",
                ),
            ),
            (
                BoundaryExample(
                    verb="Phân tích",
                    lower_level=2,
                    lower_example=(
                        "Phân tích nguyên nhân cây héo khi bón phân quá liều dựa trên hiện "
                        "tượng thẩm thấu."
                    ),
                    higher_level=3,
                    higher_example=(
                        "Phân tích dữ liệu hai thí nghiệm có biến nhiễu nhiệt độ và thiết "
                        "kế thí nghiệm "
                        "đối chứng mới để kiểm định giả thuyết."
                    ),
                    distinction=(
                        "Vận dụng cao yêu cầu kiểm soát biến nhiễu và thiết kế thực nghiệm mới."
                    ),
                ),
            ),
        ),
    ),
    "vat_li": _make_subject_rubric(
        "vat_li",
        "Vật lí",
        ("vat li", "vat ly", "li", "ly", "physics"),
        (
            (
                "Nhận biết đại lượng, đơn vị SI, định luật hoặc đọc trực tiếp giá trị từ công "
                "thức/đồ thị cơ bản."
            ),
            (
                "Giải thích bản chất hiện tượng vật lí quen thuộc, đổi đơn vị và biến đổi công "
                "thức trong bài toán hai bước."
            ),
            (
                "Phối hợp nhiều định luật bảo toàn/động lực học giải bài toán thực tiễn hoặc "
                "phân tích đồ thị nhiều giai đoạn."
            ),
            (
                "Giải bài toán vật lí tổng hợp có điều kiện biên/cực trị hoặc thiết kế phương "
                "án đo giảm sai số hệ thống."
            ),
        ),
        (
            ("Nhận diện công thức/định luật", "Đọc giá trị trực tiếp trên đồ thị"),
            ("Biến đổi đại số 2 bước", "Giải thích quan hệ tỉ lệ giữa các đại lượng"),
            ("Kết hợp nhiều định luật vào tình huống thực tế", "Phân tích đồ thị đa giai đoạn"),
            ("Tìm điều kiện cực trị/ổn định", "Thiết kế phương án thí nghiệm và đánh giá sai số"),
        ),
        (1, 2, 3, 4),
        (1, 2, 4, 6),
        (
            (
                BoundaryExample(
                    verb="Tính",
                    lower_level=0,
                    lower_example="Tính vận tốc trung bình khi vật đi 100 m trong 20 s.",
                    higher_level=2,
                    higher_example=(
                        "Tính quãng đường phanh an toàn của ô tô trên đường trơn có ma sát đổi "
                        "và kết luận xe có dừng kịp trước chướng ngại vật hay không."
                    ),
                    distinction=(
                        "Nhận biết chỉ thay 1 công thức $v = s/t$; Vận dụng nối động lực học "
                        "với điều kiện an toàn."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Giải thích",
                    lower_level=1,
                    lower_example=(
                        "Giải thích vì sao dây điện cao thế thường làm bằng nhôm có lõi thép."
                    ),
                    higher_level=2,
                    higher_example=(
                        "Giải thích sự sụt áp trên đường dây tải điện thực tế khi tăng công "
                        "suất tiêu thụ "
                        "và đề xuất giải pháp giảm hao phí."
                    ),
                    distinction=(
                        "Vận dụng đòi hỏi phân tích định lượng công suất hao phí và đề xuất "
                        "giải pháp kỹ thuật."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Phân tích",
                    lower_level=1,
                    lower_example="Phân tích các lực tác dụng lên vật đặt yên trên mặt bàn ngang.",
                    higher_level=2,
                    higher_example=(
                        "Phân tích đồ thị vận tốc–thời gian ba giai đoạn để tính tổng công cơ học."
                    ),
                    distinction=(
                        "Phân tích đồ thị đa giai đoạn kết hợp tính công đòi hỏi nhiều bước suy "
                        "luận."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Xác định",
                    lower_level=2,
                    lower_example="Xác định cường độ dòng điện qua từng nhánh mạch điện hỗn hợp.",
                    higher_level=3,
                    higher_example=(
                        "Xác định giá trị biến trở $R$ để công suất tỏa nhiệt đạt cực đại "
                        "và biện luận "
                        "sai số thực nghiệm khi ampe kế có điện trở không nhỏ."
                    ),
                    distinction=(
                        "Vận dụng cao kết hợp tối ưu tham số với phân tích sai số thực nghiệm."
                    ),
                ),
            ),
        ),
    ),
    "hoa_hoc": _make_subject_rubric(
        "hoa_hoc",
        "Hóa học",
        ("hoa hoc", "hoa", "chemistry"),
        (
            (
                "Nhận biết công thức hóa học, tên gọi IUPAC, tính chất đặc trưng hoặc hiện "
                "tượng phản ứng cơ bản."
            ),
            (
                "Cân bằng phương trình, giải thích bản chất liên kết/tính chất hóa học và tính "
                "mol theo một phản ứng chuẩn."
            ),
            (
                "Phối hợp nhiều phản ứng/định luật bảo toàn giải bài toán hỗn hợp, hiệu suất "
                "hoặc xử lí vấn đề hóa học đời sống."
            ),
            (
                "Biện luận tìm công thức cấu tạo/hỗn hợp nhiều trường hợp, tối ưu quy trình hóa "
                "học và đánh giá tác động môi trường."
            ),
        ),
        (
            ("Nhận diện công thức/nhóm chức", "Gọi tên và nêu hiện tượng chuẩn"),
            ("Viết và cân bằng phản ứng", "Giải thích tính chất từ cấu tạo"),
            ("Kết hợp bảo toàn khối lượng/electron", "Tính hiệu suất và xử lí tình huống thực tế"),
            ("Biện luận đa trường hợp", "Thiết kế quy trình điều chế/nhận biết tối ưu"),
        ),
        (1, 2, 3, 4),
        (1, 2, 4, 6),
        (
            (
                BoundaryExample(
                    verb="Tính",
                    lower_level=0,
                    lower_example="Tính khối lượng mol của $H_2SO_4$.",
                    higher_level=2,
                    higher_example=(
                        "Tính lượng vôi sống cần dùng để trung hòa nước thải có pH = 3 với "
                        "hiệu suất 85% "
                        "và dự tính chi phí xử lí."
                    ),
                    distinction=(
                        "Nhận biết chỉ cộng nguyên tử khối; Vận dụng nối nhiều bước bảo toàn "
                        "với hiệu suất thực tế."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Giải thích",
                    lower_level=1,
                    lower_example=(
                        "Giải thích vì sao không dùng xô nhôm để đựng dung dịch nước vôi trong."
                    ),
                    higher_level=2,
                    higher_example=(
                        "Giải thích cơ chế ăn mòn điện hóa ở vỏ tàu biển và đề xuất cách "
                        "gắn cực hi sinh "
                        "phù hợp kèm phương trình minh họa."
                    ),
                    distinction=(
                        "Vận dụng đòi hỏi kết hợp giải thích cơ chế với đề xuất kỹ thuật bảo vệ "
                        "kim loại."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="So sánh",
                    lower_level=1,
                    lower_example="So sánh tính axit của $HCl$ và $CH_3COOH$ cùng nồng độ.",
                    higher_level=2,
                    higher_example=(
                        "So sánh hiệu quả năng lượng và lượng phát thải $CO_2$ giữa hai "
                        "loại nhiên liệu "
                        "từ bảng nhiệt đốt cháy thực tế."
                    ),
                    distinction=(
                        "Vận dụng yêu cầu tính toán từ dữ liệu nhiệt hóa học và đánh giá môi "
                        "trường."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Xác định",
                    lower_level=2,
                    lower_example=(
                        "Xác định công thức phân tử của hợp chất hữu cơ từ phần trăm khối lượng "
                        "và phổ MS."
                    ),
                    higher_level=3,
                    higher_example=(
                        "Xác định đồng thời các đồng phân cấu tạo trong hỗn hợp X thỏa mãn "
                        "chuỗi phản ứng "
                        "và biện luận giới hạn tỉ lệ mol."
                    ),
                    distinction=(
                        "Vận dụng cao cần biện luận đa ẩn và loại nghiệm theo điều kiện hóa học."
                    ),
                ),
            ),
        ),
    ),
    "sinh_hoc": _make_subject_rubric(
        "sinh_hoc",
        "Sinh học",
        ("sinh hoc", "sinh", "biology"),
        (
            (
                "Nhận biết cấu trúc tế bào, cơ quan, thành phần hệ sinh thái hoặc khái niệm di "
                "truyền cơ bản."
            ),
            (
                "Giải thích mối liên hệ cấu tạo–chức năng, cơ chế điều hòa quen thuộc hoặc đọc "
                "sơ đồ sinh học cơ bản."
            ),
            (
                "Phân tích dữ liệu thực nghiệm/phả hệ mới, giải thích vấn đề sức khỏe–nông "
                "nghiệp và đề xuất biện pháp can thiệp."
            ),
            (
                "Tổng hợp nhiều cơ chế di truyền–tiến hóa–sinh thái để dự đoán kịch bản biến "
                "đổi và đánh giá giả thuyết thực nghiệm."
            ),
        ),
        (
            ("Nhận diện bào quan/cơ quan/khái niệm", "Nêu vai trò cơ bản"),
            ("Liên kết cấu tạo với chức năng", "Diễn giải sơ đồ/quá trình quen thuộc"),
            ("Phân tích phả hệ/bảng số liệu thực nghiệm", "Đề xuất biện pháp chăm sóc/phòng bệnh"),
            ("Dự đoán kịch bản hệ sinh thái phức hợp", "Đánh giá giả thuyết và thiết kế đối chứng"),
        ),
        (1, 2, 3, 4),
        (1, 2, 4, 5),
        (
            (
                BoundaryExample(
                    verb="Giải thích",
                    lower_level=0,
                    lower_example="Giải thích khái niệm 'quang hợp' theo SGK.",
                    higher_level=2,
                    higher_example=(
                        "Giải thích vì sao cây trồng trong nhà kính suy giảm năng suất khi "
                        "đóng kín cửa "
                        "vào buổi trưa nắng và đề xuất biện pháp điều chỉnh vi khí hậu."
                    ),
                    distinction=(
                        "Nhận biết chỉ nhắc định nghĩa; Vận dụng liên hệ yếu tố môi trường và "
                        "đề xuất canh tác."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="So sánh",
                    lower_level=1,
                    lower_example=(
                        "So sánh quá trình nguyên phân và giảm phân về số tế bào con tạo thành."
                    ),
                    higher_level=2,
                    higher_example=(
                        "So sánh hiệu quả hai chế độ tưới tiêu từ bảng tốc độ thoát hơi "
                        "nước thực nghiệm "
                        "và khuyến nghị cho vùng khô hạn."
                    ),
                    distinction="Vận dụng xử lí dữ liệu thực nghiệm mới để đưa ra khuyến nghị.",
                ),
            ),
            (
                BoundaryExample(
                    verb="Tính",
                    lower_level=1,
                    lower_example=(
                        "Tính tỉ lệ kiểu hình ở đời con trong phép lai một cặp tính trạng đơn giản."
                    ),
                    higher_level=2,
                    higher_example=(
                        "Tính xác suất sinh con không mang bệnh từ sơ đồ phả hệ 3 thế hệ "
                        "kết hợp tần số "
                        "alen trong quần thể."
                    ),
                    distinction=(
                        "Vận dụng phải suy luận kiểu gen nhiều thế hệ trước khi tính xác suất."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Phân tích",
                    lower_level=2,
                    lower_example=(
                        "Phân tích nguyên nhân kháng kháng sinh ở vi khuẩn từ biểu đồ khảo sát."
                    ),
                    higher_level=3,
                    higher_example=(
                        "Phân tích tác động dây chuyền khi mất một loài chủ chốt trong lưới "
                        "thức ăn "
                        "và đề xuất mô hình phục hồi đa dạng sinh học có kiểm chứng."
                    ),
                    distinction=(
                        "Vận dụng cao đòi hỏi phân tích tương tác đa bậc và thiết kế giải pháp "
                        "hệ thống."
                    ),
                ),
            ),
        ),
    ),
    "lich_su": _make_subject_rubric(
        "lich_su",
        "Lịch sử",
        ("lich su", "su", "history"),
        (
            (
                "Nhận biết mốc thời gian, nhân vật, địa danh, văn kiện hoặc diễn biến chính của "
                "sự kiện lịch sử."
            ),
            (
                "Trình bày nguyên nhân, diễn biến, ý nghĩa lịch sử và lí giải mối liên hệ "
                "nhân–quả cơ bản."
            ),
            (
                "So sánh nhiều sự kiện/giai đoạn, khai thác tư liệu lịch sử mới và rút ra bài "
                "học liên hệ hiện nay."
            ),
            (
                "Đánh giá phản biện nguồn sử liệu, phân tích đa góc nhìn và xây dựng luận điểm "
                "lịch sử độc lập có dẫn chứng."
            ),
        ),
        (
            ("Nhận diện mốc thời gian/nhân vật/sự kiện", "Đọc thông tin trực tiếp từ tư liệu"),
            ("Lí giải nguyên nhân–kết quả cơ bản", "Tóm lược ý nghĩa sự kiện"),
            ("So sánh hai giai đoạn/phong trào", "Khai thác tư liệu mới và rút bài học thực tiễn"),
            ("Phê phán nguồn sử liệu", "Đánh giá đa chiều vai trò lịch sử"),
        ),
        (1, 2, 3, 4),
        (1, 2, 4, 5),
        (
            (
                BoundaryExample(
                    verb="Trình bày",
                    lower_level=0,
                    lower_example=(
                        "Trình bày thời gian và địa điểm diễn ra Hội nghị thành lập Đảng."
                    ),
                    higher_level=2,
                    higher_example=(
                        "Trình bày nhận định của em về bài học ngoại giao từ hai tư liệu "
                        "lịch sử mới "
                        "và liên hệ chính sách đối ngoại hiện nay."
                    ),
                    distinction=(
                        "Nhận biết chỉ nhắc mốc sự kiện; Vận dụng đòi hỏi tổng hợp tư liệu và "
                        "liên hệ thực tiễn."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="So sánh",
                    lower_level=1,
                    lower_example=(
                        "So sánh mục tiêu cơ bản của hai phong trào yêu nước đầu thế kỉ XX."
                    ),
                    higher_level=2,
                    higher_example=(
                        "So sánh chiến lược của hai chiến dịch lớn để lí giải bước ngoặt cục diện "
                        "chiến tranh và rút ra bài học nghệ thuật quân sự."
                    ),
                    distinction=(
                        "Vận dụng không dừng ở liệt kê khác biệt mà phải rút ra quy luật/bài học."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Giải thích",
                    lower_level=1,
                    lower_example=(
                        "Giải thích nguyên nhân trực tiếp dẫn tới Chiến tranh thế giới thứ nhất."
                    ),
                    higher_level=2,
                    higher_example=(
                        "Giải thích vì sao cùng bối cảnh sau 1945 nhưng con đường phát "
                        "triển của hai "
                        "nhóm quốc gia lại phân hóa khác nhau dựa trên tư liệu."
                    ),
                    distinction="Vận dụng đòi hỏi đối chiếu đa yếu tố từ tư liệu mới.",
                ),
            ),
            (
                BoundaryExample(
                    verb="Đánh giá",
                    lower_level=2,
                    lower_example=(
                        "Đánh giá tác động của cuộc cải cách đối với đời sống kinh tế đương thời."
                    ),
                    higher_level=3,
                    higher_example=(
                        "Đánh giá độ tin cậy của hai nguồn sử liệu trái chiều về cùng sự kiện "
                        "và phản biện một nhận định phiến diện."
                    ),
                    distinction=(
                        "Vận dụng cao đòi hỏi phương pháp phê phán sử liệu và lập luận đa chiều."
                    ),
                ),
            ),
        ),
    ),
    "dia_li": _make_subject_rubric(
        "dia_li",
        "Địa lí",
        ("dia li", "dia ly", "dia", "geography"),
        (
            (
                "Nhận biết vị trí địa lí, vùng kinh tế, loại tài nguyên hoặc đọc trực tiếp số "
                "liệu trên Atlat/biểu đồ."
            ),
            (
                "Giải thích đặc điểm tự nhiên–kinh tế quen thuộc, tính toán chỉ số địa lí cơ "
                "bản (mật độ, tỉ trọng) và nhận xét biểu đồ."
            ),
            (
                "Phân tích bảng số liệu/biểu đồ kết hợp nhiều yếu tố địa lí để giải thích phân "
                "hóa lãnh thổ và đề xuất giải pháp phát triển."
            ),
            (
                "Đánh giá tổng hợp kịch bản biến đổi khí hậu/quy hoạch vùng và phản biện bài "
                "toán cân bằng kinh tế–môi trường."
            ),
        ),
        (
            ("Đọc số liệu trực tiếp trên Atlat/biểu đồ", "Nhận diện đặc điểm vùng miền"),
            ("Tính tỉ trọng/mật độ cơ bản", "Giải thích mối liên hệ tự nhiên–kinh tế"),
            ("Phân tích bảng số liệu đa chỉ tiêu", "Đề xuất giải pháp phát triển bền vững"),
            ("Đánh giá kịch bản quy hoạch lãnh thổ", "Cân đối xung đột kinh tế–môi trường"),
        ),
        (1, 2, 3, 4),
        (1, 2, 4, 5),
        (
            (
                BoundaryExample(
                    verb="Tính",
                    lower_level=0,
                    lower_example="Tính tổng sản lượng lúa của vùng từ hai số liệu cho sẵn.",
                    higher_level=2,
                    higher_example=(
                        "Tính tốc độ tăng trưởng và cơ cấu GDP từ bảng số liệu 3 giai đoạn, "
                        "từ đó giải thích xu hướng chuyển dịch kinh tế vùng."
                    ),
                    distinction=(
                        "Vận dụng kết hợp xử lí số liệu đa giai đoạn với giải thích nguyên nhân "
                        "kinh tế."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Giải thích",
                    lower_level=1,
                    lower_example="Giải thích vì sao miền Bắc Việt Nam có mùa đông lạnh.",
                    higher_level=2,
                    higher_example=(
                        "Giải thích nguy cơ xâm nhập mặn gia tăng ở Đồng bằng sông Cửu Long "
                        "từ bảng số liệu "
                        "và đề xuất hai giải pháp thích ứng nông nghiệp."
                    ),
                    distinction="Vận dụng gắn phân tích số liệu thực tế với giải pháp thích ứng.",
                ),
            ),
            (
                BoundaryExample(
                    verb="So sánh",
                    lower_level=1,
                    lower_example="So sánh chế độ mưa của vùng khí hậu phía Bắc và phía Nam.",
                    higher_level=2,
                    higher_example=(
                        "So sánh lợi thế phát triển du lịch bền vững giữa hai vùng kinh tế "
                        "và đề xuất định hướng liên kết vùng."
                    ),
                    distinction=(
                        "Vận dụng đòi hỏi tổng hợp nhiều nhân tố và đưa ra định hướng quy hoạch."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Phân tích",
                    lower_level=2,
                    lower_example="Phân tích tác động của đô thị hóa nhanh tới hạ tầng giao thông.",
                    higher_level=3,
                    higher_example=(
                        "Phân tích mâu thuẫn giữa khai thác khoáng sản và bảo tồn lưu vực sông "
                        "trong kịch bản biến đổi khí hậu để phản biện phương án quy hoạch."
                    ),
                    distinction=(
                        "Vận dụng cao yêu cầu phân tích hệ thống và cân bằng mục tiêu trái chiều."
                    ),
                ),
            ),
        ),
    ),
    "tin_hoc": _make_subject_rubric(
        "tin_hoc",
        "Tin học",
        ("tin hoc", "tin", "informatics", "computer science", "khoa hoc may tinh"),
        (
            (
                "Nhận biết cú pháp, kiểu dữ liệu, thiết bị phần cứng, khái niệm mạng/CSDL hoặc "
                "kết quả lệnh đơn lẻ."
            ),
            (
                "Đọc hiểu đoạn mã ngắn, lần vết thuật toán cơ bản và giải thích lỗi cú "
                "pháp/lô-gic đơn giản."
            ),
            (
                "Thiết kế thuật toán/truy vấn SQL hoặc viết chương trình giải bài toán thực tế "
                "có kiểm tra biên."
            ),
            (
                "Tối ưu độ phức tạp thuật toán, thiết kế kiến trúc dữ liệu tổng quát hoặc đánh "
                "giá an toàn/hiệu năng hệ thống."
            ),
        ),
        (
            ("Nhận diện cú pháp/kiểu dữ liệu/khái niệm", "Xác định đầu ra lệnh đơn"),
            ("Lần vết vòng lặp/hàm ngắn", "Giải thích nguyên nhân lỗi lô-gic cơ bản"),
            ("Xây dựng thuật toán/truy vấn cho bài toán mới", "Xử lí trường hợp biên và kiểm thử"),
            ("Tối ưu độ phức tạp thời gian–bộ nhớ", "Phản biện thiết kế và chứng minh tính đúng"),
        ),
        (1, 2, 3, 4),
        (1, 2, 4, 6),
        (
            (
                BoundaryExample(
                    verb="Xác định",
                    lower_level=0,
                    lower_example="Xác định kiểu dữ liệu của biến `x = 3.5` trong Python.",
                    higher_level=2,
                    higher_example=(
                        "Xác định nguyên nhân sai kết quả của đoạn mã tìm kiếm nhị phân ở "
                        "trường hợp biên "
                        "và viết lại hàm sửa lỗi kèm bộ test."
                    ),
                    distinction=(
                        "Nhận biết chỉ đọc kiểu biến; Vận dụng phải phân tích biên và sửa thuật "
                        "toán."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Giải thích",
                    lower_level=1,
                    lower_example=(
                        "Giải thích sự khác nhau giữa khóa chính và khóa ngoại trong bảng quan hệ."
                    ),
                    higher_level=2,
                    higher_example=(
                        "Giải thích vì sao truy vấn báo cáo bị chậm khi bảng đạt 1 triệu dòng và "
                        "đề xuất chỉ mục phù hợp."
                    ),
                    distinction=(
                        "Vận dụng đòi hỏi gắn lí thuyết CSDL vào bài toán hiệu năng thực tế."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Viết",
                    lower_level=1,
                    lower_example="Viết vòng lặp in ra các số chẵn từ 2 đến 20.",
                    higher_level=2,
                    higher_example=(
                        "Viết hàm chuẩn hóa và phát hiện giao dịch trùng lặp từ tệp CSV thực tế "
                        "kèm xử lí dữ liệu rỗng."
                    ),
                    distinction=(
                        "Vận dụng kết hợp nhiều cấu trúc dữ liệu và xử lí ngoại lệ thực tế."
                    ),
                ),
            ),
            (
                BoundaryExample(
                    verb="Phân tích",
                    lower_level=2,
                    lower_example=(
                        "Phân tích độ phức tạp của hai cách sắp xếp trên mảng 1000 phần tử."
                    ),
                    higher_level=3,
                    higher_example=(
                        "Phân tích giới hạn bộ nhớ cho bài toán luồng dữ liệu lớn và thiết "
                        "kế thuật toán "
                        "tối ưu $O(n \\log k)$ kèm chứng minh tính đúng."
                    ),
                    distinction=(
                        "Vận dụng cao yêu cầu tối ưu hóa thuật toán dưới ràng buộc tài nguyên "
                        "và chứng minh."
                    ),
                ),
            ),
        ),
    ),
}

_FALLBACK_RUBRIC = _make_subject_rubric(
    "chung",
    "Phổ thông (chung)",
    ("chung", "general", "khac"),
    (
        "Nhận biết khái niệm, sự kiện, quy tắc hoặc thông tin tường minh trực tiếp.",
        "Diễn giải ý nghĩa, liên hệ hai yếu tố quen thuộc hoặc thực hiện biến đổi cơ bản.",
        (
            "Vận dụng kiến thức vào tình huống mới/thực tiễn qua nhiều bước suy luận và đề xuất "
            "phương án."
        ),
        (
            "Tổng hợp liên chủ đề, tối ưu có ràng buộc hoặc đánh giá phản biện đa chiều trong "
            "bối cảnh không mẫu mực."
        ),
    ),
    (
        ("Nhận diện trực tiếp", "Nhắc lại định nghĩa/quy tắc"),
        ("Giải thích mối liên hệ quen thuộc", "Biến đổi cơ bản 2 bước"),
        ("Chuyển giao vào ngữ cảnh thực tiễn mới", "Phối hợp nhiều bước suy luận"),
        ("Biện luận tối ưu/tham số", "Phản biện đa chiều và thiết kế giải pháp mới"),
    ),
    (1, 2, 3, 4),
    (1, 2, 4, 6),
    (
        (
            BoundaryExample(
                verb="Giải thích",
                lower_level=0,
                lower_example="Giải thích khái niệm cơ bản theo định nghĩa SGK.",
                higher_level=2,
                higher_example=(
                    "Giải thích hiện tượng thực tiễn mới và đề xuất giải pháp khắc phục."
                ),
                distinction="Cùng động từ nhưng khác số bước suy luận và mức chuyển giao ngữ cảnh.",
            ),
        ),
        (
            BoundaryExample(
                verb="So sánh",
                lower_level=0,
                lower_example="So sánh trực tiếp hai giá trị cho sẵn.",
                higher_level=1,
                higher_example="So sánh hai đối tượng theo các tiêu chí bản chất đã học.",
                distinction=(
                    "Thông hiểu yêu cầu đối chiếu theo thuộc tính thay vì so giá trị đơn lẻ."
                ),
            ),
        ),
        (
            BoundaryExample(
                verb="Tính",
                lower_level=0,
                lower_example="Tính trực tiếp giá trị một biểu thức một phép toán.",
                higher_level=2,
                higher_example=(
                    "Tính chi phí thực tế theo nhiều điều kiện rồi chọn phương án tối ưu."
                ),
                distinction="Vận dụng yêu cầu mô hình hóa đa bước và quyết định phương án.",
            ),
        ),
        (
            BoundaryExample(
                verb="Phân tích",
                lower_level=2,
                lower_example="Phân tích nguyên nhân sự cố từ một bảng số liệu thực tế.",
                higher_level=3,
                higher_example=(
                    "Phân tích xung đột nhiều yếu tố và phản biện giải pháp tối ưu tổng quát."
                ),
                distinction="Vận dụng cao đòi hỏi tư duy hệ thống và phản biện.",
            ),
        ),
    ),
)

_ALIAS_TO_KEY: dict[str, str] = {}
for _key, _rubric in SUBJECT_COGNITIVE_RUBRICS.items():
    _ALIAS_TO_KEY[_key] = _key
    for _alias in _rubric.aliases:
        _ALIAS_TO_KEY[_alias] = _key

_SORTED_ALIAS_KEYS: tuple[tuple[str, str], ...] = tuple(
    sorted(_ALIAS_TO_KEY.items(), key=lambda pair: (-len(pair[0].split()), -len(pair[0])))
)


def _strip_accents(text: str) -> str:
    norm = unicodedata.normalize("NFD", str(text or "").strip().casefold().replace("đ", "d"))
    cleaned = "".join(ch for ch in norm if not unicodedata.combining(ch))
    return " ".join(cleaned.split())


def resolve_subject_key(subject: str = "") -> str:
    norm = _strip_accents(subject)
    if not norm:
        return "chung"
    if norm in _ALIAS_TO_KEY:
        return _ALIAS_TO_KEY[norm]
    spaced = " ".join(re.sub(r"[-/_,.;:()]+", " ", norm).split())
    if spaced in _ALIAS_TO_KEY:
        return _ALIAS_TO_KEY[spaced]
    for alias, key in _SORTED_ALIAS_KEYS:
        if alias and re.search(rf"(?:^|\s){re.escape(alias)}(?:\s|$)", spaced):
            return key
    return "chung"


def get_subject_cognitive_rubric(subject: str = "", *, scale: Literal[3, 4] = 4) -> dict[str, Any]:
    """Trả về rubric nhận thức chuẩn cho một môn (hỗ trợ thang 4 mức và tương thích thang 3 mức)."""
    key = resolve_subject_key(subject)
    rubric = SUBJECT_COGNITIVE_RUBRICS.get(key, _FALLBACK_RUBRIC)
    return rubric.to_dict(scale=scale)


def list_supported_subjects(*, scale: Literal[3, 4] = 4) -> list[dict[str, Any]]:
    """Liệt kê toàn bộ môn học phổ thông cốt lõi đã có rubric nhận thức."""
    return [rubric.to_dict(scale=scale) for rubric in SUBJECT_COGNITIVE_RUBRICS.values()]


def normalize_cognitive_level(raw_level: Any, *, scale: Literal[3, 4] = 4) -> int:
    """Chuẩn hóa mức nhận thức từ số nguyên hoặc tên tiếng Việt sang chỉ số 0..3 (hoặc 0..2)."""
    if type(raw_level) is int:
        max_lv = 2 if scale == 3 else 3
        if 0 <= raw_level <= max_lv:
            return raw_level
        if scale == 3 and raw_level == 3:
            return 2
    token = _strip_accents(str(raw_level or ""))
    mapping = {
        "0": 0,
        "nb": 0,
        "nhan biet": 0,
        "1": 1,
        "th": 1,
        "thong hieu": 1,
        "2": 2,
        "vd": 2,
        "van dung": 2,
        "3": 2 if scale == 3 else 3,
        "vdc": 2 if scale == 3 else 3,
        "van dung cao": 2 if scale == 3 else 3,
    }
    if token in mapping:
        return mapping[token]
    return 0


def format_cognitive_rubric_prompt(subject: str = "", *, scale: Literal[3, 4] = 4) -> str:
    """Tạo đoạn mô tả rubric nhận thức ngắn gọn để nhúng vào prompt AI sinh/kiểm câu hỏi."""
    data = get_subject_cognitive_rubric(subject, scale=scale)
    lines = [
        f"RUBRIC NHẬN THỨC MÔN {data['subjectName'].upper()} "
        f"(thang {scale} mức — KHÔNG phân mức mù theo động từ):"
    ]
    for lv in data["levels"]:
        ops = "; ".join(lv["reasoningOperations"])
        lines.append(
            f"- {lv['name']} (tối thiểu {lv['minReasoningSteps']} bước): {lv['learningOutcome']} "
            f"Thao tác: {ops}."
        )
    return "\n".join(lines)


_SHARED_VERBS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("Giải thích", re.compile(r"\bgiai\s+thich\b")),
    ("So sánh", re.compile(r"\bso\s+sanh\b")),
    ("Phân tích", re.compile(r"\bphan\s+tich\b")),
    ("Chứng minh", re.compile(r"\bchung\s+minh\b")),
    ("Đánh giá", re.compile(r"\bdanh\s+gia\b")),
    ("Xác định", re.compile(r"\bxac\s+dinh\b")),
    ("Trình bày", re.compile(r"\btrinh\s+bay\b")),
    ("Tính", re.compile(r"\btinh\b(?!\s+(?:chat|huong|toan\s+an\s+toan|hop\s+le|dung))")),
    ("Nêu", re.compile(r"\bneu\b")),
    ("Viết", re.compile(r"\bviet\b")),
)

_HIGH_SYNTHESIS_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "biện luận tham số / điều kiện tổng quát",
        re.compile(
            r"\b(?:tham\s+so\s+[a-z]|voi\s+moi\s+[a-z]|bien\s+luan|tong\s+quat\s+hoa|chung\s+minh\s+bat\s+dang\s+thuc)\b"
        ),
    ),
    (
        "tối ưu hóa dưới ràng buộc",
        re.compile(
            r"\b(?:gia\s+tri\s+(?:lon|nho)\s+nhat|cuc\s+tri|toi\s+uu\s+(?:hoa|do\s+phuc\s+tap)|rang\s+buoc\s+bien\s+doi|dieu\s+kien\s+rang\s+buoc)\b"
        ),
    ),
    (
        "phản biện / đánh giá đa nguồn / thiết kế kiểm chứng",
        re.compile(
            r"\b(?:phan\s+bien|trai\s+chieu|da\s+nguon|da\s+chieu|thiet\s+ke\s+thi\s+nghiem|bien\s+nhieu|do\s+tin\s+cay|phe\s+phan\s+su\s+lieu|chung\s+minh\s+tinh\s+dung)\b"
        ),
    ),
)

_APPLICATION_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "chuyển giao sang ngữ cảnh thực tiễn / đời sống mới",
        re.compile(
            r"\b(?:thuc\s+tien|thuc\s+te|doi\s+song|mot\s+cua\s+hang|mot\s+doanh\s+nghiep|"
            r"lai\s+suat|gui\s+tiet\s+kiem|kinh\s+xe|nha\s+kinh|nuoc\s+thai|"
            r"hien\s+tuong\s+(?:kinh\s+xe|dong\s+suong|an\s+mon|tham\s+thau|ngung\s+tu|"
            r"thuc\s+te|thuc\s+tien|doi\s+song|trong\s+doi\s+song)|"
            r"truong\s+hop\s+bien|nguy\s+co|du\s+an|ke\s+hoach|tinh\s+huong)\b"
        ),
    ),
    (
        "đề xuất giải pháp / lựa chọn phương án có căn cứ",
        re.compile(
            r"\b(?:de\s+xuat|giai\s+phap|bien\s+phap|chon\s+phuong\s+an|phuong\s+an\s+(?:toi\s+uu|co\s+loi|phu\s+hop)|"
            r"khuyen\s+nghi|thich\s+ung|sua\s+loi|khac\s+phuc)\b"
        ),
    ),
    (
        "khai thác ngữ liệu / bảng số liệu mới và liên hệ nhiều lớp",
        re.compile(
            r"\b(?:ngoai\s+sgk|ngu\s+lieu\s+moi|hai\s+van\s+ban|bang\s+so\s+lieu|pha\s+he|"
            r"lien\s+he|ket\s+hop|tu\s+do\s+(?:suy\s+ra|giai\s+thich|rut\s+ra|ket\s+luan)|sau\s+do|dong\s+thoi)\b"
        ),
    ),
)

_UNDERSTANDING_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "liên kết nguyên nhân – kết quả / cơ chế",
        re.compile(
            r"\b(?:vi\s+sao|tai\s+sao|nguyen\s+nhan|tac\s+dung|y\s+nghia|moi\s+lien\s+he|co\s+che|ban\s+chat)\b"
        ),
    ),
    (
        "biến đổi hoặc đối chiếu theo tiêu chí quen thuộc",
        re.compile(
            r"\b(?:rut\s+gon|bien\s+doi|can\s+bang|chuyen\s+doi|theo\s+\d+\s+tieu\s+chi|tieu\s+chi|"
            r"phan\s+biet|khac\s+nhau|tinh\s+chat|dien\s+giai|paraphrase|su\s+bien\s+thien)\b"
        ),
    ),
)

_DIRECT_RECALL_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "nhắc lại định nghĩa / khái niệm / ký hiệu trực tiếp",
        re.compile(
            r"\b(?:theo\s+dinh\s+nghia|trong\s+sgk|theo\s+sgk|nghia\s+goc|ky\s+hieu|don\s+vi\s+do|"
            r"kieu\s+du\s+lieu|ten\s+goi|khai\s+niem|moc\s+thoi\s+gian|thoi\s+gian\s+va\s+dia\s+diem|"
            r"cong\s+thuc\s+hoa\s+hoc|khoi\s+luong\s+mol|ten\s+bien\s+phap)\b"
        ),
    ),
    (
        "phép tính hoặc đối chiếu đơn bước trực tiếp",
        re.compile(
            r"^(?:tinh|so\s+sanh)\s+(?:gia\s+tri\s+)?(?:cua\s+)?(?:bieu\s+thuc\s+)?[\d\s+\-*/^=().x,$\\frac{}va]+[.?:]?$"
        ),
    ),
)

_SUBPART_RE = re.compile(r"(?:^|\s)(?:[a-d]\)|\([a-d]\)|y\s+[1-4]|phan\s+[1-4]|buoc\s+[1-4])")


def _extract_shared_verb(norm_stem: str) -> str | None:
    best_pos: int | None = None
    best_verb: str | None = None
    for verb, pattern in _SHARED_VERBS:
        m = pattern.search(norm_stem)
        if m and (best_pos is None or m.start() < best_pos):
            best_pos = m.start()
            best_verb = verb
    return best_verb


def _estimate_reasoning_steps(
    stem: str,
    explanation: str,
    solution_steps: Sequence[str],
    rubric: Sequence[Mapping[str, Any]],
    *,
    high_hits: int,
    app_hits: int,
    und_hits: int,
    recall_hits: int,
    q_type: str,
) -> int:
    norm_stem = _strip_accents(stem)
    explicit_steps = [str(s).strip() for s in solution_steps if str(s).strip()]
    if explicit_steps:
        step_est = len(explicit_steps)
    else:
        exp_clauses = [
            part.strip()
            for part in re.split(r"(?:[\n;]+|\.\s+(?=[A-ZĐÀ-Ỹ0-9$]))", str(explanation or ""))
            if len(part.strip()) >= 12
        ]
        rubric_count = len(
            [
                r
                for r in rubric
                if isinstance(r, Mapping)
                and str(
                    r.get("text") or r.get("criterion") or r.get("content") or r.get("step") or ""
                ).strip()
            ]
        )
        if q_type == "essay" and rubric_count >= 2:
            step_est = max(len(exp_clauses), rubric_count)
        elif exp_clauses:
            step_est = len(exp_clauses)
        else:
            step_est = 1

    # Phân tích cấu trúc yêu cầu trong đề (số mệnh đề yêu cầu/ràng buộc)
    demand_parts = 1
    if len(_SUBPART_RE.findall(norm_stem)) >= 2:
        demand_parts += len(_SUBPART_RE.findall(norm_stem)) - 1
    if re.search(
        r"\b(?:va\s+(?:so\s+sanh|de\s+xuat|giai\s+thich|ket\s+luan|chon|rut\s+ra|chung\s+minh|phan\s+bien|viet\s+lai)|tu\s+do|sau\s+do)\b",
        norm_stem,
    ):
        demand_parts += 1
    if high_hits >= 1:
        step_est = max(step_est, 4)
    elif app_hits >= 2 or (app_hits >= 1 and demand_parts >= 2):
        step_est = max(step_est, 3)
    elif app_hits == 1:
        step_est = max(step_est, 2 + (1 if demand_parts >= 2 else 0))
    elif und_hits >= 1:
        step_est = max(step_est, 2)
    elif recall_hits >= 1 and not explicit_steps:
        step_est = 1
    else:
        step_est = max(step_est, demand_parts)
    return max(1, min(8, int(step_est)))


def assess_cognitive_level(
    question: Mapping[str, Any],
    *,
    subject: str = "",
    declared_level: Any = None,
    scale: Literal[3, 4] = 4,
) -> dict[str, Any]:
    """Đánh giá mức nhận thức theo cấu trúc suy luận (tránh gán mù theo động từ trùng)."""
    stem = str(question.get("stem") or "").strip()
    explanation = str(question.get("explanation") or "").strip()
    raw_steps = question.get("solutionSteps")
    solution_steps = [str(s) for s in raw_steps] if isinstance(raw_steps, (list, tuple)) else []
    raw_rubric = question.get("rubric")
    rubric = (
        [r for r in raw_rubric if isinstance(r, Mapping)]
        if isinstance(raw_rubric, (list, tuple))
        else []
    )
    q_type = normalize_question_type(question.get("type"), default="mcq")
    if q_type not in {"mcq", "truefalse", "short", "essay"}:
        q_type = {
            "choice": "mcq",
            "trac nghiem": "mcq",
            "nhieu lua chon": "mcq",
            "dung sai": "truefalse",
            "dung-sai": "truefalse",
            "dung/sai": "truefalse",
            "tra loi ngan": "short",
            "tu luan": "essay",
        }.get(_strip_accents(q_type), q_type)

    raw_decl = question.get("level") if declared_level is None else declared_level
    decl_4 = normalize_cognitive_level(raw_decl, scale=4)
    decl_eff = normalize_cognitive_level(raw_decl, scale=scale)

    rubric_data = get_subject_cognitive_rubric(subject, scale=4)
    norm_stem = _strip_accents(stem)
    shared_verb = _extract_shared_verb(norm_stem)

    high_ops = [label for label, pat in _HIGH_SYNTHESIS_PATTERNS if pat.search(norm_stem)]
    app_ops = [label for label, pat in _APPLICATION_PATTERNS if pat.search(norm_stem)]
    und_ops = [label for label, pat in _UNDERSTANDING_PATTERNS if pat.search(norm_stem)]
    recall_ops = [label for label, pat in _DIRECT_RECALL_PATTERNS if pat.search(norm_stem)]

    # Nhận diện thêm bài toán 1 bước rất ngắn (VD: "Tính 2 + 3", "So sánh -5 và -2")
    word_count = len(norm_stem.split())
    if (
        not high_ops
        and not app_ops
        and not und_ops
        and not recall_ops
        and word_count <= 14
        and shared_verb in {"Tính", "So sánh", "Nêu", "Xác định", "Trình bày"}
    ):
        recall_ops.append("thao tác nhận diện / tính toán một bước trực tiếp")

    estimated_steps = _estimate_reasoning_steps(
        stem,
        explanation,
        solution_steps,
        rubric,
        high_hits=len(high_ops),
        app_hits=len(app_ops),
        und_hits=len(und_ops),
        recall_hits=len(recall_ops),
        q_type=q_type,
    )

    observed_ops: list[str] = []
    if high_ops:
        observed_ops.extend(high_ops)
        suggested_4 = 3
    elif len(app_ops) >= 2 or (len(app_ops) >= 1 and estimated_steps >= 3):
        observed_ops.extend(app_ops)
        if und_ops:
            observed_ops.extend(und_ops[:1])
        suggested_4 = 2
    elif len(app_ops) == 1:
        observed_ops.extend(app_ops)
        suggested_4 = 2 if (q_type == "essay" or estimated_steps >= 3) else 1
    elif und_ops and not recall_ops:
        observed_ops.extend(und_ops)
        suggested_4 = 1 if estimated_steps <= 3 else 2
    elif recall_ops and not und_ops:
        observed_ops.extend(recall_ops)
        suggested_4 = 0
    elif recall_ops and und_ops:
        observed_ops.extend(recall_ops)
        suggested_4 = 0 if word_count <= 16 and estimated_steps <= 1 else 1
    else:
        if estimated_steps >= 4:
            suggested_4 = 3
            observed_ops.append("chuỗi suy luận nhiều bước mở rộng")
        elif estimated_steps == 3:
            suggested_4 = 2
            observed_ops.append("suy luận phối hợp nhiều bước")
        elif estimated_steps == 2:
            suggested_4 = 1
            observed_ops.append("biến đổi / giải thích hai bước")
        else:
            suggested_4 = 0
            observed_ops.append("nhận biết / thao tác trực tiếp một bước")

    observed_ops = list(dict.fromkeys(observed_ops))
    suggested_eff = min(2, suggested_4) if scale == 3 else suggested_4
    declared_name = LEVEL_NAMES_4[decl_eff]
    suggested_name = LEVEL_NAMES_4[suggested_eff]

    declared_rubric = rubric_data["levels"][decl_4]
    suggested_rubric = rubric_data["levels"][suggested_4]
    expected_min_steps = int(declared_rubric["minReasoningSteps"])

    aligned = decl_eff == suggested_eff
    reason = ""
    if not aligned:
        verb_note = (
            f"Câu dùng động từ dùng chung '{shared_verb}' (có thể xuất hiện ở nhiều mức), "
            if shared_verb
            else ""
        )
        ops_text = "; ".join(observed_ops)
        if decl_eff > suggested_eff:
            reason = (
                f"{verb_note}đang gắn mức '{declared_name}' "
                f"(yêu cầu tối thiểu {expected_min_steps} bước suy luận) "
                f"nhưng cấu trúc câu chỉ thể hiện thao tác [{ops_text}] "
                f"với ước lượng {estimated_steps} bước; "
                f"gợi ý điều chỉnh về '{suggested_name}'."
            )
        else:
            reason = (
                f"{verb_note}đang gắn mức '{declared_name}' nhưng cấu trúc câu đòi hỏi thao tác "
                f"[{ops_text}] với ước lượng {estimated_steps} bước suy luận; "
                f"gợi ý nâng lên '{suggested_name}'."
            )

    return {
        "aligned": aligned,
        "severity": "ok" if aligned else "warning",
        "code": "ok" if aligned else "cognitive_level_mismatch",
        "subject": rubric_data["subjectName"],
        "scale": scale,
        "declaredLevel": decl_eff,
        "declaredLevelName": declared_name,
        "suggestedLevel": suggested_eff,
        "suggestedLevelName": suggested_name,
        "sharedVerb": shared_verb,
        "observedOperations": observed_ops,
        "estimatedSteps": estimated_steps,
        "expectedMinSteps": expected_min_steps,
        "reason": reason,
        "rubricReference": {
            "declared": declared_rubric,
            "suggested": suggested_rubric,
        },
    }


def _to_p100(value: Any, *, field_label: str = "Điểm") -> int:
    if (
        value is None
        or isinstance(value, bool)
        or not isinstance(value, (int, float, str, Decimal))
    ):
        raise AIError("invalid_rubric", f"{field_label} không hợp lệ.")
    try:
        dec = Decimal(str(value).strip().replace(",", "."))
        if not dec.is_finite():
            raise AIError("invalid_rubric", f"{field_label} phải là số hữu hạn hợp lệ.")
        scaled = dec * Decimal("100")
        rounded = scaled.quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        raise AIError("invalid_rubric", f"{field_label} không phải số hợp lệ.") from None
    if abs(scaled - rounded) > Decimal("0.0001"):
        raise AIError(
            "invalid_rubric",
            f"{field_label} chỉ hỗ trợ tối đa 2 chữ số thập phân (ví dụ 0,25 hoặc 0,40).",
        )
    p100 = int(rounded)
    if not 5 <= p100 <= 1000:
        raise AIError("invalid_rubric", f"{field_label} phải nằm trong khoảng 0,05 đến 10,00 điểm.")
    return p100


def _q4_to_p100(value: Any, *, field_label: str = "pointsQ4") -> int:
    if (
        value is None
        or isinstance(value, bool)
        or not isinstance(value, (int, float, str, Decimal))
    ):
        raise AIError("invalid_rubric", f"{field_label} không hợp lệ.")
    try:
        dec = Decimal(str(value).strip().replace(",", "."))
        if not dec.is_finite():
            raise AIError("invalid_rubric", f"{field_label} không hợp lệ.")
        scaled = dec * Decimal("25")
        rounded = scaled.quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        raise AIError("invalid_rubric", f"{field_label} không hợp lệ.") from None
    if abs(scaled - rounded) > Decimal("0.0001"):
        raise AIError("invalid_rubric", f"{field_label} không hợp lệ.")
    p100 = int(rounded)
    if not 5 <= p100 <= 1000:
        raise AIError("invalid_rubric", f"{field_label} không hợp lệ.")
    return p100


def _question_points_p100(question: Mapping[str, Any]) -> int:
    if question.get("points") is not None:
        return _to_p100(question["points"], field_label="Điểm câu hỏi")
    if question.get("pointsQ4") is not None:
        return _q4_to_p100(question["pointsQ4"], field_label="pointsQ4 của câu hỏi")
    raise AIError("invalid_rubric", "Câu hỏi chưa khai báo tổng điểm (points hoặc pointsQ4).")


def _rubric_item_text(item: Mapping[str, Any]) -> str:
    return str(
        item.get("text") or item.get("criterion") or item.get("content") or item.get("step") or ""
    ).strip()


def _rubric_item_p100(item: Mapping[str, Any], idx: int) -> int:
    if item.get("points") is not None:
        return _to_p100(item["points"], field_label=f"Điểm ý barem #{idx}")
    if item.get("pointsQ4") is not None:
        return _q4_to_p100(item["pointsQ4"], field_label=f"pointsQ4 ý barem #{idx}")
    raise AIError("invalid_rubric", f"Ý barem #{idx} chưa có điểm.")


def validate_open_essay_rubric(question: Mapping[str, Any]) -> dict[str, Any]:
    """Kiểm barem tự luận mở: tổng điểm khớp điểm câu và cơ chế chấp nhận lập luận khác."""
    expected_p100 = _question_points_p100(question)
    raw_rubric = question.get("rubric")
    issues: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []
    normalized_items: list[dict[str, Any]] = []
    total_p100 = 0

    if not isinstance(raw_rubric, (list, tuple)) or not raw_rubric:
        issues.append(
            {
                "code": "empty_rubric",
                "message": "Câu tự luận cần tối thiểu 1 ý barem kèm điểm thành phần.",
            }
        )
    else:
        for idx, item in enumerate(raw_rubric, 1):
            if not isinstance(item, Mapping):
                issues.append(
                    {
                        "code": "invalid_rubric_item",
                        "index": idx - 1,
                        "message": f"Ý barem #{idx} không đúng định dạng đối tượng.",
                    }
                )
                continue
            text = _rubric_item_text(item)
            if not text:
                issues.append(
                    {
                        "code": "empty_rubric_text",
                        "index": idx - 1,
                        "message": f"Ý barem #{idx} đang thiếu nội dung luận điểm.",
                    }
                )
                continue
            try:
                item_p100 = _rubric_item_p100(item, idx)
            except AIError as err:
                issues.append(
                    {
                        "code": "invalid_rubric_points",
                        "index": idx - 1,
                        "message": str(err),
                    }
                )
                continue
            total_p100 += item_p100
            entry: dict[str, Any] = {
                "text": text,
                "points": round(item_p100 / 100.0, 2),
                "required": bool(item.get("required", True)),
                "teacherAdjusted": bool(item.get("teacherAdjusted", False)),
            }
            if item_p100 % 25 == 0:
                entry["pointsQ4"] = item_p100 // 25
            if item.get("criterion"):
                entry["criterion"] = str(item["criterion"]).strip()
            normalized_items.append(entry)

    if normalized_items and total_p100 != expected_p100:
        issues.append(
            {
                "code": "rubric_points_sum_mismatch",
                "rubricTotalPoints": round(total_p100 / 100.0, 2),
                "expectedPoints": round(expected_p100 / 100.0, 2),
                "deltaPoints": round((total_p100 - expected_p100) / 100.0, 2),
                "message": (
                    f"Tổng điểm các luận điểm barem là {total_p100 / 100:.2f} điểm, "
                    f"không khớp điểm câu hỏi ({expected_p100 / 100:.2f} điểm)."
                ),
            }
        )

    accept_alt = question.get("acceptAlternativeReasoning")
    if accept_alt is None:
        accept_alt = True
    else:
        accept_alt = bool(accept_alt)
    alt_criteria = str(
        question.get("alternativeReasoningCriteria") or DEFAULT_ALTERNATIVE_REASONING_CRITERIA
    ).strip()

    if not accept_alt:
        warnings.append(
            {
                "code": "alternative_reasoning_disabled",
                "message": (
                    "Câu tự luận mở đang tắt tùy chọn chấp nhận cách lập luận khác có căn cứ; "
                    "khuyến nghị bật để tránh chấm cứng theo đúng từng từ khóa mẫu."
                ),
            }
        )

    return {
        "ok": len(issues) == 0,
        "expectedPoints": round(expected_p100 / 100.0, 2),
        "rubricTotalPoints": round(total_p100 / 100.0, 2),
        "pointsMatched": bool(normalized_items) and total_p100 == expected_p100,
        "acceptAlternativeReasoning": accept_alt,
        "alternativeReasoningCriteria": alt_criteria,
        "teacherAdjusted": bool(
            question.get("rubricTeacherAdjusted")
            or any(item.get("teacherAdjusted") for item in normalized_items)
        ),
        "editable": True,
        "rubric": normalized_items,
        "issues": issues,
        "warnings": warnings,
    }


def evaluate_open_essay_response(
    question: Mapping[str, Any],
    *,
    matched_item_indices: Sequence[int] = (),
    alternative_approach: bool = False,
    has_valid_evidence: bool = False,
    logically_valid: bool = False,
    alternative_summary: str = "",
) -> dict[str, Any]:
    """Đánh giá bài tự luận mở theo barem, hỗ trợ chấp nhận cách lập luận khác có căn cứ."""
    report = validate_open_essay_rubric(question)
    if not report["ok"]:
        raise AIError("invalid_rubric", report["issues"][0]["message"])

    items = report["rubric"]
    max_p100 = round(report["expectedPoints"] * 100)
    unique_matched = sorted({int(i) for i in matched_item_indices if 0 <= int(i) < len(items)})
    direct_p100 = sum(round(items[i]["points"] * 100) for i in unique_matched)

    alt_accepted = False
    awarded_p100 = direct_p100
    if alternative_approach:
        if report["acceptAlternativeReasoning"] and has_valid_evidence and logically_valid:
            alt_accepted = True
            awarded_p100 = max_p100
            feedback = (
                "Chấp nhận cách lập luận khác có căn cứ và lô-gic chặt chẽ theo barem tự luận mở"
                + (f" ({alternative_summary.strip()})." if alternative_summary.strip() else ".")
            )
        elif not report["acceptAlternativeReasoning"]:
            feedback = (
                "Barem hiện không bật chấp nhận cách lập luận khác; "
                "chỉ chấm theo các ý mẫu đã khớp."
            )
        else:
            missing_parts = []
            if not has_valid_evidence:
                missing_parts.append("dẫn chứng/căn cứ")
            if not logically_valid:
                missing_parts.append("lập luận lô-gic nhất quán")
            feedback = (
                f"Cách lập luận khác chưa đạt trọn điểm vì còn thiếu {' và '.join(missing_parts)}."
            )
    else:
        feedback = (
            f"Đạt {len(unique_matched)}/{len(items)} luận điểm trong barem "
            f"({awarded_p100 / 100:.2f}/{max_p100 / 100:.2f} điểm)."
        )

    return {
        "awardedPoints": round(awarded_p100 / 100.0, 2),
        "maxPoints": round(max_p100 / 100.0, 2),
        "matchedItemIndices": unique_matched,
        "alternativeReasoningAccepted": alt_accepted,
        "acceptAlternativeReasoning": report["acceptAlternativeReasoning"],
        "feedback": feedback,
    }


def adjust_essay_rubric(
    question: Mapping[str, Any],
    *,
    rubric_items: Sequence[Mapping[str, Any]],
    question_points: float | None = None,
    accept_alternative_reasoning: bool | None = None,
    alternative_reasoning_criteria: str | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Cho phép giáo viên chỉnh từng ý/điểm barem tự luận mở mà không khóa cứng lần sửa sau."""
    updated = copy.deepcopy(dict(question))
    if question_points is not None:
        new_q_p100 = _to_p100(question_points, field_label="Điểm câu hỏi")
        updated["points"] = round(new_q_p100 / 100.0, 2)
        if new_q_p100 % 25 == 0:
            updated["pointsQ4"] = new_q_p100 // 25
        else:
            updated.pop("pointsQ4", None)

    cleaned_items: list[dict[str, Any]] = []
    for idx, raw in enumerate(rubric_items, 1):
        if not isinstance(raw, Mapping):
            raise AIError("invalid_rubric", f"Ý barem #{idx} không hợp lệ.")
        text = _rubric_item_text(raw)
        if not text:
            raise AIError("invalid_rubric", f"Ý barem #{idx} không được để trống.")
        item_p100 = _rubric_item_p100(raw, idx)
        entry: dict[str, Any] = {
            "text": text,
            "points": round(item_p100 / 100.0, 2),
            "teacherAdjusted": True,
        }
        if item_p100 % 25 == 0:
            entry["pointsQ4"] = item_p100 // 25
        if raw.get("criterion"):
            entry["criterion"] = str(raw["criterion"]).strip()
        if raw.get("required") is not None:
            entry["required"] = bool(raw["required"])
        cleaned_items.append(entry)

    updated["rubric"] = cleaned_items
    updated["rubricTeacherAdjusted"] = True
    if accept_alternative_reasoning is not None:
        updated["acceptAlternativeReasoning"] = bool(accept_alternative_reasoning)
    elif "acceptAlternativeReasoning" not in updated:
        updated["acceptAlternativeReasoning"] = True
    if alternative_reasoning_criteria is not None:
        cleaned_criteria = str(alternative_reasoning_criteria).strip()
        if cleaned_criteria:
            updated["alternativeReasoningCriteria"] = cleaned_criteria[:1000]
    elif "alternativeReasoningCriteria" not in updated:
        updated["alternativeReasoningCriteria"] = DEFAULT_ALTERNATIVE_REASONING_CRITERIA

    validation = validate_open_essay_rubric(updated)
    if not validation["ok"]:
        raise AIError("invalid_rubric", validation["issues"][0]["message"])
    return updated, validation
