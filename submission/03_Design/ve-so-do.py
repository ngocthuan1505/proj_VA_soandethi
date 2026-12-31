"""Tạo các sơ đồ PDF bằng reportlab và phông Arial trên Windows."""
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics as pm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import simpleSplit
from reportlab.lib.colors import HexColor
import math
for f,t in [('R','arial'),('B','arialbd')]:
    pm.registerFont(TTFont(f,'C:/Windows/Fonts/'+t+'.ttf'))
navy='#12345A';teal='#006E68';gray='#47647A';ice='#EFF5FA';mint='#E1F5EF';rust='#9F4622';sand='#FDEEDF'
W,H=900,600
def txt(x,y,s,z=12,f='R',col=navy,a='left'):
    c.setFillColor(HexColor(col));c.setFont(f,z)
    if a=='mid':c.drawCentredString(x,H-y,s)
    else:c.drawString(x,H-y,s)
def box(x,y,w,h,color=ice):
    c.setFillColor(HexColor(color));c.roundRect(x,H-y-h,w,h,7,fill=1,stroke=0)
def line(x,y,u,v,color=teal,lw=1.3):
    c.setLineWidth(lw);c.setStrokeColor(HexColor(color));c.line(x,H-y,u,H-v)
def arrow(x,y,u,v,label='',color=teal):
    line(x,y,u,v,color)
    t=math.atan2(v-y,u-x)
    for d in (-.48,.48):line(u,v,u-8*math.cos(t+d),v-8*math.sin(t+d),color)
    if label:
        if y==v:txt((x+u)/2,y-7,label,10,'B',color,'mid')
        else:txt(x+7,(y+v)/2+4,label,10,'B',color)
def node(x,y,s,w=165,h=62,mode=0):
    a,b=s.split('|')
    box(x-w/2,y-h/2,w,h,[ice,mint,sand][mode])
    txt(x,y-4,a,12,'B',[navy,teal,rust][mode],'mid')
    txt(x,y+15,b,10,'R',gray,'mid')
    assert pm.stringWidth(a,'B',12)<w-4 and pm.stringWidth(b,'R',10)<w-4,s
def start(i,title,sub):
    global c
    c=Canvas(str(folder/(i+'.pdf')),pagesize=(W,H))
    c.setTitle(title)
    txt(35,33,'EXAMAKER     /     KIẾN TRÚC VÀ THIẾT KẾ                                      CSC10014     •     93db779',11,'B',teal)
    txt(805,33,i[:2]+' / 11',11,'B',teal)
    txt(35,72,title,25,'B')
    txt(35,100,sub,12,'R',gray)
    line(35,119,865,119,navy)
def end(note,src):
    box(34,508,832,47,mint)
    for k,l in enumerate(simpleSplit(note,'R',12,794)):txt(49,529+16*k,l)
    txt(35,579,src,10,'R',gray);c.showPage();c.save()
def seq(i,title,sub,actors,steps,note,src):
    start(i,title,sub)
    xs=[106+688*j/(len(actors)-1) for j in range(len(actors))]
    for j,(x,a) in enumerate(zip(xs,actors)):
        box(x-75,137,150,34,navy);txt(x,159,a,12,'B','#FFFFFF','mid')
        c.setDash([3,4]);line(x,171,x,489,'#98AEBD',.8);c.setDash([])
    for k,(a,b,s) in enumerate(steps):
        y=204+k*281/(len(steps)-1)
        arrow(xs[a],y,xs[b],y,str(k+1)+'. '+s,rust if '409' in s or 'dừng' in s else teal)
        assert pm.stringWidth(str(k+1)+'. '+s,'B',10)<abs(xs[b]-xs[a]),s
    end(note,src)
folder=Path(__file__).resolve().parent/'Diagrams'
folder.mkdir(exist_ok=True)
start('01-Context','Ngữ cảnh sử dụng','Các bên trao đổi dữ liệu với hệ thống. Giáo viên quyết định phiên bản nào được phát hành.')
node(450,302,'ExaMaker|Bàn soạn và dịch vụ Python',212,94,1)
node(116,302,'Giáo viên|Chủ đề và học liệu')
node(784,302,'Mô hình tùy chọn|Dịch vụ đã cấu hình')
node(450,178,'Học liệu|Tệp và trang được chọn',210)
node(450,444,'Học sinh|Nhận bản đã tách lời giải',215)
arrow(199,283,344,283,'Phạm vi, ma trận');arrow(344,331,199,331,'Đề và khóa chấm')
arrow(556,283,701,283,'Ngữ cảnh có phép');arrow(701,331,556,331,'Đề xuất')
arrow(450,209,450,255,'Nội dung');arrow(450,349,450,413,'Bản học sinh do giáo viên phát')
end('Đường đến học sinh biểu diễn việc giao đề sau khi giáo viên duyệt. Demo ngoại tuyến không gửi tài liệu tới nhà cung cấp.','Đối chiếu • local_workspace.py, ai_router.py, local_documents.py')
start('02-Components','Thành phần và trách nhiệm','Mũi tên thể hiện hướng gọi. Python xử lý nghiệp vụ và lưu trạng thái.')
node(450,174,'Trình duyệt|app.js · mvp.js',205)
node(450,296,'FastAPI|local_workspace.py',205,62,1)
arrow(450,205,450,265,'HTTP / JSON')
for x,s in [(126,'Kho trạng thái|workspace_store.py'),(342,'Truy xuất|hybrid_retrieval.py'),(558,'Điều phối AI|ai_router.py'),(774,'Trộn và xuất|exam_shuffle.py + kết xuất')]:
    node(x,440,s,194);line(x,366,x,409);arrow(x,366,x,409)
line(126,366,774,366);line(450,327,450,366)
end('Tách lớp giao diện khỏi phép kiểm. Khi nhà cung cấp không sẵn sàng, các thao tác soạn, trộn và xuất từ đề có sẵn vẫn có đường chạy riêng.','Mã nguồn • assets/ui và backend/src/mach_backend')
start('03-DFD0','Luồng dữ liệu mức 0','P0 là ranh giới ứng dụng. Các luồng đi qua biên được phân rã trong sơ đồ mức 1.')
node(450,312,'P0 · Quản lý đề|Truy xuất, sinh, duyệt, xuất',224,96,1)
node(115,312,'E1 · Giáo viên|Chủ phiên soạn')
node(785,312,'E2 · Dịch vụ AI|Tùy cấu hình')
for y,a,b,t in [(289,198,338,'Tệp, cấu hình'),(342,338,198,'Đề, cảnh báo, ZIP'),(289,562,702,'Trích đoạn, yêu cầu'),(342,702,562,'Ứng viên, kết quả')]:arrow(a,y,b,y,t)
node(450,175,'E3 · Kho học liệu|Nguồn đã chọn',204)
arrow(450,206,450,264,'Tài liệu và trang')
node(450,450,'E4 · Người nhận|Bản học sinh',204)
arrow(450,360,450,419,'Đề đã duyệt qua E1')
end('Đầu ra ZIP có thể gồm cả đáp án. Chỉ chuyển bản học sinh sang E4. Tệp và yêu cầu của E1 không tự cấp quyền gửi dữ liệu sang E2.','Phạm vi • luồng soạn và xuất đề, không bao gồm phòng thi trực tuyến')
start('04-DFD1','Luồng dữ liệu mức 1','E là tác nhân, P là xử lý, D là kho dữ liệu. Các nhãn trên mũi tên mô tả dữ liệu trao đổi.')
xs=[114,338,562,786]
for y,labels in [(179,['E1 / E3 · Nguồn|Tài liệu, trang','D1 · source_chunks|Chủ, trang, phiên bản','E2 · AI|Sinh và giải lại','E1 · Giáo viên|Xem và duyệt']), (316,['P1 · Nhập|Tách đoạn','P2 · Tìm|Lọc trước xếp hạng','P3 · Kiểm|Đối chiếu khóa','P4 · Lưu|So phiên bản']), (452,['E4 · Học sinh|Chỉ nhận đề','E1 · Giáo viên|Tách bản phát','P5 · Xuất|Trộn và kết xuất','D2 · kv|state và rev'])]:
    for x,s in zip(xs,labels):node(x,y,s,150,60,1 if s[0]=='P' else 2 if s[0]=='D' else 0)
for x,y,u,v,t in [(114,209,114,286,'Trang'),(189,316,263,316,'Đoạn'),(328,286,328,209,''),(350,209,350,286,'Top-k'),(413,316,487,316,'Căn cứ'),(551,286,551,209,''),(574,209,574,286,'Ứng viên'),(637,316,711,316,'Nháp'),(776,286,776,209,''),(799,209,799,286,'Duyệt'),(786,346,786,422,'Đề, rev'),(711,452,637,452,'Đề'),(487,452,413,452,'ZIP'),(263,452,189,452,'Đề')]:arrow(x,y,u,v,t)
for x,t in [(318,'Chỉ mục'),(541,'Yêu cầu'),(766,'Nháp')]:txt(x-56,252,t,10,'B',teal)
end('P2 ghi chỉ mục và đọc các đoạn thuộc phạm vi. P3 gọi AI khi được phép. P4 dừng nếu phiên bản đã đổi. P5 không gửi cả ZIP tới học sinh.','Đối chiếu • hybrid_retrieval.py, poc_scoped_patch.py, workspace_store.py, exam_shuffle.py')
start('05-ERD','Mô hình lưu trữ và quan hệ logic','Khóa chính ghi bằng PK. Đường nối dưới đây là quan hệ nghiệp vụ, không hàm ý ràng buộc khóa ngoại SQL.')
for x,y,title,fields in [(168,218,'kv',['PK  key','value · JSON trạng thái','rev · phiên bản ghi','updated · thời điểm']), (450,218,'exam trong value',['id · revision','questions[] · matrix[]','docs[] · layout','current chọn đề trong state']), (732,218,'source_chunks',['PK  chunk_id','owner_id · doc_id · version','page_number · chunk_index','text · norm_text · embedding_json']), (168,411,'matrix_pending',['PK  job_id','owner · payload','receipt · reviews']), (450,411,'matrix_trace',['PK  ordinal','job_id · payload','Dấu vết theo công việc']), (732,411,'question trong exam',['id · v · type · points','options · answer · rubric','Liên kết bằng ID khi trộn'])]:
    box(x-111,y-70,222,140,ice);box(x-111,y-70,222,32,navy);txt(x-97,y-49,title,12,'B','#FFFFFF')
    for j,t in enumerate(fields):txt(x-97,y-14+j*19,t,10)
arrow(279,218,339,218,'1 : N');arrow(561,218,621,218,'docs');arrow(279,411,339,411,'1 : N')
line(450,288,450,313);line(450,313,732,313);arrow(732,313,732,341);txt(565,307,'1 đề · N câu',10,'B',teal)
end('Bản ghi kv chứa JSON lồng nhau. rev của kho, revision của đề và v của câu là các mức khác nhau. Không dùng vị trí câu làm khóa nhận dạng.','Lược đồ SQLite • workspace_store.py và hybrid_retrieval.py   /   Ví dụ JSON • 04_Evaluation/toan-hieu-dinh.json')
seq('06-Sequence-Export','Trộn đề và tải bản xuất','Tái hiện từ demo.py với đề Toán 12 đã hiệu đính.', ['Giáo viên','Bàn soạn','FastAPI','Bộ trộn','Bộ xuất'],[(0,1,'Chọn 101–110'),(1,2,'POST shuffle'),(2,3,'Đề, cấu hình, seed'),(3,2,'10 mã và ánh xạ'),(2,1,'variants'),(1,2,'POST export-pack'),(2,4,'Mã, vai trò, định dạng'),(4,2,'Gói đề và khóa'),(2,1,'URL tải'),(1,0,'Kiểm bản phát')],'HTML dùng mười mã. Word và PDF dùng hai mã đầu. Nếu tạo gói lỗi, dừng tải và không dùng lại tệp cũ.','POST /api/variants/shuffle   •   POST /api/variants/export-pack   •   GET theo URL trả về')
seq('07-Sequence-AI','Sinh đề và kiểm tra độc lập','Luồng logic khi bật kiểm độc lập. Các vai trò mô hình có thể dùng chung nhà cung cấp.', ['Giáo viên','Điều phối','Bộ sinh','Bộ giải','Kho đề'],[(0,1,'Ma trận, nguồn, quyền'),(1,2,'Yêu cầu có phạm vi'),(2,1,'Câu và đáp án nháp'),(1,3,'Câu đã ẩn khóa và lời giải'),(3,1,'Kết quả độc lập'),(1,0,'Nếu lệch, dừng và báo'),(1,0,'Nếu khớp, trình duyệt'),(0,1,'Xác nhận phiên bản'),(1,4,'Kiểm phiên bản trước ghi')],'Hai dòng báo lệch và trình duyệt là hai nhánh loại trừ. Ca RT8 kiểm nhánh bất đồng khi sửa câu. Kết quả khớp vẫn cần giáo viên rà kiến thức.','Mã đối chiếu • ai_questions.py, ai_router.py, poc_scoped_patch.py   /   Bằng chứng • doi-chieu.txt')
seq('08-Sequence-Source','Nhập và truy xuất học liệu','Trình tự khái quát ở mức nghiệp vụ. search.py gọi trực tiếp hai hàm Python với SQLite tạm.', ['Giáo viên','Ứng dụng','Bộ chỉ mục','SQLite'],[(0,1,'Chọn học liệu và trang'),(1,2,'Chủ, tài liệu, phiên bản'),(2,3,'Ghi đoạn và số trang'),(0,1,'Truy vấn và phạm vi'),(1,2,'Tìm trong nguồn đã chọn'),(2,3,'Lọc chủ và phiên bản'),(3,2,'Đoạn hợp lệ'),(2,1,'Xếp hạng và trả top-k'),(1,0,'Trang nguồn hoặc rỗng')],'Thiếu trang hoặc sai phiên bản phải dừng truy xuất trong phạm vi đó. Không tự mở rộng sang tài liệu khác.','hybrid_retrieval.py   •   index_document_chunks   /   search_hybrid_chunks')
start('09-Activity','Quy trình giáo viên soạn đề','Đọc từ trên xuống. Nhánh màu cam chỉ rõ điểm phải dừng hoặc quay lại.')
for y,k,t in [(167,0,'Chọn nguồn và ma trận|Xác định phạm vi'),(255,1,'Nguồn hợp lệ?|Kiểm quyền và trang'),(343,1,'Đủ câu, đúng khóa?|Kiểm độc lập và rà tay'),(442,0,'Duyệt và xuất|Đối chiếu bản học sinh')]:
    node(442,y,t,218,54,k)
for y,v,t in [(194,228,''),(282,316,'Có · soạn câu'),(370,415,'Có · xác nhận')]:arrow(442,y,442,v,t)
node(740,255,'Chọn lại nguồn|Không gửi nội dung',200,54,2)
arrow(551,255,640,255,'Không',rust);line(740,228,740,167,rust);arrow(740,167,551,167,'Chọn lại',rust)
node(141,343,'Giữ bản nháp|Báo câu thiếu hoặc sai',198,54,2)
arrow(333,343,240,343,'Không',rust);line(141,316,141,255,rust);arrow(141,255,333,255,'Rà và sửa',rust)
node(740,442,'Bản đã phát hành|Tách riêng khóa',200,54,1);arrow(551,442,640,442,'Đạt')
end('Nếu bản gốc đổi khi đang duyệt, tải lại và đối chiếu đề xuất mới. Quy trình phát hành là kiểm soát của giáo viên.','Điểm kiểm • R1, R5, R7   /   Ca liên quan • RT2, RT3, RT5, RT6 và RT8')
start('10-Deployment','Hai cách chạy ứng dụng','Mô hình triển khai theo mã nguồn. Nhánh Docker đã kiểm trong CI, không mô tả cấu hình máy chủ thật.')
for x,t,items in [(236,'A   /   DEMO TRÊN MÁY', ['Chrome|127.0.0.1 · 4198','Uvicorn + FastAPI|local_workspace.create_app','Kho tạm|SQLite · xóa khi dừng']), (664,'B   /   CONTAINER CI', ['Bộ kiểm HTTP|Cổng loopback tạm','Docker · UID 10001|team_workspace:app · 4182','/var/lib/soande|local · team · textbook-library'])]:
    box(x-195,142,390,344,ice);txt(x,165,t,12,'B',teal,'mid')
    for j,s in enumerate(items):node(x,212+112*j,s,252,56,1 if j==1 else 0)
    arrow(x,240,x,296,'HTTP');arrow(x,352,x,408,'Đọc / ghi')
end('Không cấp quyền ghi vào thư mục mã. Đường dẫn thư viện phải thuộc vùng ghi được. Muốn giữ dữ liệu lâu dài cần cấu hình lưu bền riêng.','Nguồn • Mo-ban-soan.py, Dockerfile, .github/workflows/ci.yml, scripts/kiem-docker-nhom.py')
seq('11-Sequence-Conflict','Xử lý bản sửa xung đột','Quan hệ giữa thao tác ở hai thẻ và phiên bản lưu trong kho.', ['Thẻ A','API trạng thái','Kho SQLite','Thẻ B'],[(0,1,'Đọc bản hiện hành'),(3,1,'Đọc cùng phiên bản'),(0,1,'Ghi kèm rev cũ'),(1,2,'Kiểm và lưu thay đổi'),(2,1,'Phiên bản tăng'),(3,1,'Ghi với rev đã cũ'),(1,3,'409 · dừng ghi'),(3,1,'Tải lại và đối chiếu')],'Không tự ghi đè đề mới. Với đề xuất AI, cần kiểm phiên bản ở cả trước và sau khi đợi mô hình.','Kiểm thử • test_local_workspace.py, test_ai_patch.py   /   Hợp đồng • GET và PUT /api/kv')
