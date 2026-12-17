const test=require('node:test'),assert=require('node:assert/strict'),m=require('../scripts/search.cjs')
test('组合查找不合并同岗位联系人',()=>{
 const rows=m.index(m.demo())
 assert.deepEqual(m.select(rows,['north','ＢＵＹＥＲ','London']).map(r=>r.r),[2,3,5])
 assert.deepEqual(m.select(rows,['','',''],true).map(r=>r.r),[2,5])
 assert.equal(m.project(rows[3]).groupStart,2)
 assert.deepEqual(m.select(rows,['north','Manager','London']),[])
})
test('列别名、列冲突和公式',()=>{
 assert.deepEqual(m.guess(['职位','地区','公司名称']),[2,0,1])
 const s=m.demo();s.headers.push('公司')
 assert.throws(()=>m.index(s))
 assert.throws(()=>m.index(s,[0,0,2]))
 s.rows[0].cells[0].error='公式'
 assert.throws(()=>m.index(s,[0,1,2]))
})
test('一万行筛选保留源行和零值',()=>{
 const s=m.demo()
 s.rows=Array.from({length:10000},(_,i)=>({r:i+2,cells:['Company '+i,'Sales',i%2?'Paris':'广州','0'].map(v=>({v,type:'str'}))}))
 const rows=m.index(s)
 assert.equal(m.select(rows,['','sales','广州']).length,5000)
 assert.equal(m.select(rows,['company 9999','','paris'])[0].r,10001)
 assert.equal(m.select(rows,['','',''],true).length,0)
})
