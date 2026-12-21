"""Chạy từ thư mục 04_Evaluation, truyền đường dẫn backend/src của phiên bản cần kiểm."""
from pathlib import Path
import sys,json
sys.path.insert(0,str(Path(sys.argv[1]).resolve()))
from mach_backend.ai_questions import saved_answer,saved_answer_label
from mach_backend.exam_shuffle import detect_position_dependent_options,_safe_code_slug
mc=dict(id='m1',type='mcq',options=['1','2','3','4'],answerKnown=True,answer=0)
multi=dict(mc,multiSelect=True,answers=[0,2])
tf=dict(mc,type='truefalse',options=['Ý 1','Ý 2','Ý 3'],truthValues=[True,False,True],answer='ĐSĐ')
rows=[]
for label,fn,inp,want in [('single',saved_answer,mc,0),('multi',saved_answer,multi,(0,2)),('label',saved_answer_label,multi,'A, C'),('tf3',saved_answer,tf,(True,False,True)),('slug',_safe_code_slug,'Đề 1','De_1'),('lock',lambda q:detect_position_dependent_options(q)[0],dict(mc,options=['1','2','3','Cả (A) và (B) đều đúng']),True),('free',lambda q:detect_position_dependent_options(q)[0],dict(mc,stem='Cho tam giác ABC'),False)]:
    try: actual=fn(inp)
    except Exception as error: actual=type(error).__name__
    rows.append(dict(case=label,expected=want,observed=actual,passed=actual==want))
print(json.dumps(rows,ensure_ascii=False))

if '--check' in sys.argv: assert all(r['passed'] for r in rows)
