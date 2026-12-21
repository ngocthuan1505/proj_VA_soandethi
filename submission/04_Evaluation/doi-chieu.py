from pathlib import Path
import sys,tempfile,runpy,contextlib
sys.path[:0]=[str(Path('src').resolve()),str(Path('tests').resolve())]
setup=runpy.run_path('tests/test_poc_scoped_patch.py')['setup'].__wrapped__
with tempfile.TemporaryDirectory() as tmp,contextlib.contextmanager(setup)(Path(tmp)) as state:
 app,client,exam,_,request,edits,_=state
 edits[2]["content"]=0
 response=client.post('/api/assistant/patch',json=request)
 print(response.status_code,response.json())
 print('Đề gốc giữ nguyên',app.state.store.exam(exam["id"])[1]==exam)
 print('Chi tiết A/B', 'bản nháp chọn A, lượt giải lại chọn B' in response.text)
 assert response.status_code==409 and response.json()['code']=='answer_disagreement'
 assert app.state.store.exam(exam["id"])[1]==exam

 assert 'bản nháp chọn A, lượt giải lại chọn B' in response.text
