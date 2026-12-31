from pathlib import Path
import json
from copy import deepcopy
base=Path(__file__).parent
e=json.loads((base/'toan.json').read_text(encoding='utf8'))
x=deepcopy(e)
q=x['questions'][22]
assert q['type']=='essay'
q['stem']=q['stem'].split('b)')[0]+r'b) Gọi $A,B$ là hai điểm cực trị của đồ thị. Khi $m$ thay đổi trên $\mathbb{R}$, khoảng cách từ $O$ đến đường thẳng $AB$ có giá trị lớn nhất không? Giải thích.'
q['explanation']=r"""a) Khi $m=1$, $y=x^3-3x^2$ và $y'=3x(x-2)$. Hàm số đồng biến trên $(-\infty,0)$ và $(2,+\infty)$, nghịch biến trên $(0,2)$. Cực đại tại $(0,0)$ và cực tiểu tại $(2,-4)$.
b) Đặt $t=x-m$, ta có $y=t^3-3t+m^3-3m$. Đạo hàm $3(t^2-1)$ đổi dấu tại $t=-1$ và $t=1$. Ở hai điểm này, $t^3=t$, nên $y=-2x+m^3-m$. Do đó $AB:2x+y-m^3+m=0$. Khoảng cách $d(O,AB)=|m^3-m|/\sqrt{5}$ tăng không giới hạn khi $m$ tiến đến dương vô cực. Vậy khoảng cách không có giá trị lớn nhất."""
q['rubric'][0]['text']='Xét đúng dấu đạo hàm, khoảng đơn điệu và hai cực trị khi $m=1$.'
q['rubric'][2]['text']='Lập đúng phương trình đường thẳng qua hai cực trị, tính khoảng cách và chứng minh không có giá trị lớn nhất.'
q['v']+=1
q['check']=None
x['title']='Đề thực nghiệm Toán 12 – Bốn phần'
x['revision']+=1
x['chat']=[]
assert x['questions'][:22]==e['questions'][:22] and sum(r['points'] for r in q['rubric'])==q['points']
for m in range(-20,21):
 for a in (m-1,m+1):
  assert a**3-3*m*a*a+3*(m*m-1)*a==-2*a+m**3-m
(base/'toan-hieu-dinh.json').write_text(json.dumps(x,ensure_ascii=False,indent=2),encoding='utf8')
