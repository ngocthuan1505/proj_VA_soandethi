"""Chạy từ backend. Mỗi lần mở dùng thư mục thử mới."""
from pathlib import Path
import tempfile,sys,os,json
import uvicorn
from fastapi.testclient import TestClient
sys.path.insert(0,str(Path('src').resolve()))
with tempfile.TemporaryDirectory(prefix='ExaMakerDemo-') as tmp:
    os.environ['MACH_DATA_DIR']=tmp
    os.environ['MACH_AI_MANAGED']='0'
    os.environ['MACH_ALLOW_LAN_ROOMS']='0'
    os.environ['MACH_DEMO_SEED']='0'
    from mach_backend.local_workspace import create_app
    app=create_app(Path(tmp))
    exam=json.loads((Path(__file__).resolve().parent/'toan-hieu-dinh.json').read_text(encoding='utf8'))
    with TestClient(app,headers={'Origin':'http://testserver'}) as c:
        c.put('/api/kv',json={'key':'state','value':{'exams':[exam],'current':exam['id'],'prefs':[]}},headers={'If-Match':'0'}).raise_for_status()
        assert len(c.get('/api/kv?key=state').json()['value']['exams'][0]['questions'])==23
        print('Đã nạp 23 câu vào kho tạm. Dừng máy chủ sẽ xóa dữ liệu phiên thử.')
    if '--test' not in sys.argv:
        uvicorn.run(create_app(Path(tmp)),host='127.0.0.1',port=4198)
