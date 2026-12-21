"""Từ backend chạy bằng Python 3.12 với môi trường uv của dự án."""
from pathlib import Path
import json, os, sys, tempfile, csv, zipfile, io, copy, time, statistics
sys.path.insert(0,str(Path('src').resolve()))
root=Path(__file__).resolve().parent
out=root/'ban-in-sau-sua'
out.mkdir(exist_ok=True)
from collections import Counter
from fastapi.testclient import TestClient
with tempfile.TemporaryDirectory() as td:
    os.environ['MACH_DATA_DIR']=td
    os.environ['MACH_AI_MANAGED']='0'
    from mach_backend.local_workspace import create_app
    from mach_backend.exam_shuffle import shuffle_exam_variants
    e=json.loads((root/'toan-hieu-dinh.json').read_text(encoding='utf8'))
    e['title']='Đề thực nghiệm Toán 12 – Bốn phần'
    src=copy.deepcopy(e)
    qs=e['questions']
    idx={q['id']:(i+1,q) for i,q in enumerate(qs)}
    exp=Counter({(r['topic'],r['type'],i):n for r in e['matrix'] for i,n in enumerate(r['targets']) if n})
    def check(x):return exp==Counter((q['topic'],q['type'],q['level']) for q in x)
    print('Ma trận',check(qs),len(qs),sum(q['points'] for q in qs))
    assert len(idx)==23 and check(qs)
    times={}
    for k in [2,5,10]:
        cfg=dict(codes=[str(101+i) for i in range(k)],shuffleOptions=True,shuffleQuestions=True,shuffleTrueFalseStatements=True,groupMode='by-part',seed='CSC10014-Toan12')
        shuffle_exam_variants(e,cfg)
        arr=[]
        for _ in range(30):
            start=time.perf_counter_ns()
            shuffle_exam_variants(e,cfg)
            arr.append(round((time.perf_counter_ns()-start)/1e6,3))
        times[k]=arr
        print(k,statistics.median(arr),sorted(arr)[28])
    (out/'ms.json').write_text(json.dumps(times),encoding='utf8')
    with TestClient(create_app(Path(td)),headers={'Origin':'http://testserver'}) as client:
        resp=client.post('/api/variants/shuffle',json=dict(exam=e,config=cfg))
        print('HTTP',resp.status_code)
        if resp.status_code!=200:print(resp.text[:210]);resp.raise_for_status()
        data=resp.json()
        assert len(data['variants'])==10
        rows=[];signatures=set()
        for v in data['variants']:
            vq=v['exam']['questions']
            assert check(vq) and len(vq)==23 and {q['id'] for q in vq}==set(idx)
            assert sum(q['points'] for q in vq)==10
            signatures.add(tuple(q['id'] for q in vq))
            for pos,q in enumerate(vq,1):
                n,old=idx[q['id']]
                assert all(q[x]==old[x] for x in ('stem','level','topic','type','points'))
                ty=q['type']
                a=b=''
                if ty=='mcq':
                    a,b='ABCD'[old['answer']],'ABCD'[q['answer']]
                    assert sorted(q['options'])==sorted(old['options']) and q['options'][q['answer']]==old['options'][old['answer']]
                elif ty=='truefalse':
                    assert sorted(zip(q['options'],q['truthValues'],strict=True))==sorted(zip(old['options'],old['truthValues'],strict=True))
                elif ty=='short':assert old['answerText']==q['answerText']
                elif ty=='essay':assert old['rubric']==q['rubric']
                rows.append([v['code'],pos,n,ty,a,b,q['points']])
        assert e==src and len(signatures)==10 and len(rows)==230
        print('Thứ tự',len(signatures),'đổi vị trí',sum(r[1]!=r[2] for r in rows),'đổi nhãn',sum(r[4]!=r[5] for r in rows))
        print(rows[:5])
        with (out/'anh-xa.csv').open('w',encoding='utf-8-sig',newline='') as stream:
            w=csv.writer(stream);w.writerow(['Mã','Vị trí mới','Vị trí cũ','Loại','Nhãn gốc','Nhãn mới','Điểm']);w.writerows(rows)
        for fmt,count in [('html',10),('docx',2),('pdf',2)]:
            r=client.post('/api/variants/export-pack',json=dict(exam=e,variants=data['variants'][:count],format=fmt,includeTeacherCopies=True,includeAnswerKey=True,allowDraft=True))
            print(fmt,r.status_code)
            r.raise_for_status()
            z=client.get(r.json()['url']); z.raise_for_status()
            with zipfile.ZipFile(io.BytesIO(z.content)) as pack:
                print(len(pack.namelist()),pack.namelist()[:3])
                assert pack.testzip()==None
                for name in pack.namelist():
                    if name.endswith(('.pdf','.docx')) and ('101' in name or '102' in name):
                        (out/Path(name).name).write_bytes(pack.read(name))
            (out/('Toan-'+fmt+'.zip')).write_bytes(z.content)
