"""Thử tìm nguồn trong SQLite tạm, không gọi dịch vụ ngoài."""
from pathlib import Path
import sys,sqlite3,json
sys.path.insert(0,str(Path('src').resolve()))
from mach_backend.hybrid_retrieval import index_document_chunks,search_hybrid_chunks
db=sqlite3.connect(':memory:')
db.row_factory=sqlite3.Row
pages=[
'Ứng dụng đạo hàm. Xét dấu đạo hàm để xác định khoảng đồng biến và nghịch biến của hàm số.',
'Tích phân xác định bằng hiệu giá trị của một nguyên hàm tại cận trên và cận dưới.',
'Hình học không gian Oxyz. Vectơ pháp tuyến của mặt phẳng nhận các hệ số trước x, y, z.',
'Xác suất có điều kiện được tính khi biến cố điều kiện có xác suất dương.',
'Số liệu ghép nhóm. Khoảng biến thiên là hiệu hai đầu mút của các nhóm ngoài cùng.',
'Thể tích khối tròn xoay quanh trục hoành được tính bằng tích phân diện tích thiết diện.']
index_document_chunks(db,'teacher','toan',pages,version=3)
index_document_chunks(db,'other','cam',['Đạo hàm đồng biến, tích phân, xác suất có điều kiện.'])
cases=[('khoảng đồng biến',1),('nguyên hàm',2),('vectơ pháp tuyến',3),('xác suất có điều kiện',4),('khoảng biến thiên',5),('thể tích khối tròn xoay',6),('khoang dong bien',1),('nguyen ham',2),('vecto phap tuyen',3),('xac suat co dieu kien',4),('khoang bien thien',5),('the tich khoi tron xoay',6)]
for q,want in cases:
    hits=search_hybrid_chunks(db,'teacher',q,['toan','cam'],top_k=3)
    if q==cases[0][0]:print(hits[:1])
    assert hits and hits[0]['pageNumber']==want
    assert all(r['docId']=='toan' for r in hits)
    print(q,want,[r['pageNumber'] for r in hits])
stale=search_hybrid_chunks(db,'teacher','nguyên hàm',[{'docId':'toan','version':2}])



assert not stale
print('stale',stale)
