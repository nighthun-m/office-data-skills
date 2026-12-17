'use strict'
const ContactSearch = (() => {
  const labels=['Company','Job title','Location']
  const aliases=[['公司','企业','公司名称','单位','客户名称','企业名称','company','company name','organization','employer'],
    ['职位','岗位','职务','职称','job title','title','position','role'],
    ['地区','区域','城市','所在地','地址','城市名称','location','region','city','address']]
  const norm=s=>String(s??'').normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ')
  function guess(headers) {
    return aliases.map(names=>{
      const matched=headers.map((s,i)=>names.includes(norm(s))?i:-1).filter(i=>i>=0)
      return matched.length===1?matched[0]:-1
    })
  }
  function index(sheet,cols=guess(sheet.headers)){
    if(cols.length!==3||new Set(cols).size!==3||cols.some(i=>!Number.isInteger(i)||!sheet.headers[i]))throw Error('Choose three distinct columns / 请确认公司、职位、地区三列')
    const groups=new Map()
    return sheet.rows.map(({r,cells})=>{
      if(cells.some(c=>c?.error))throw Error('Check formulas and types at row / 请检查公式或类型，行 '+r)
      const signature=JSON.stringify(cells.map(c=>c?[c.type,c.v]:null))
      if(!groups.has(signature))groups.set(signature,[])
      const group=groups.get(signature)
      group.push(r)
      const values=cols.map(i=>cells[i]?.v??'')
      return {r,values,keys:values.map(norm),group}
    })
  }
  function select(rows,filters,dupes=false){
    const keys=filters.map(norm)
    return rows.filter(x=>(!dupes||x.group.length>1)&&keys.every((k,i)=>!k||x.keys[i].includes(k)))
  }
  function project({r,values,group}){
    return {row:r,company:values[0],title:values[1],location:values[2],groupStart:group.length>1?group[0]:null,groupSize:group.length}
  }
  function demo(){
    const data=[['Northwind Demo','Buyer','London','A01'],['Northwind Demo','Buyer','London','A02'],['Acorn Demo','Sales','London','A03'],['Northwind Demo','Buyer','London','A01'],['Acorn Demo','Manager','York','A04'],['Northwind Demo','Buyer','Berlin','A05'],['Northwind Demo','Sales','London','A06']]
    return {headers:[...labels,'Record'],rows:data.map((values,i)=>({r:i+2,cells:values.map(v=>({v,type:'str'}))}))}
  }
  return {labels,guess,index,select,project,demo}
})()
if(typeof module!=='undefined'){
  module.exports=ContactSearch
  if(require.main===module){
    try{
      const fs=require('node:fs')
      const [mode,file,...args]=process.argv.slice(2)
      if(!['demo','inspect','find'].includes(mode))throw Error('Use demo, inspect, or find')
      const s=mode==='demo'?ContactSearch.demo():require('./xlsx.cjs').read(new Uint8Array(fs.readFileSync(file)))
      if(mode==='inspect')console.log(JSON.stringify({headers:s.headers,records:s.rows.length}))
      else {
        const options=new Map()
        while(args.length){
          const k=args.shift()
          if(!['--company','--title','--location','--cols','--duplicates','--out'].includes(k)||options.has(k))throw Error('Invalid option '+k)
          const v=k==='--duplicates'?true:args.shift()
          if(v!==true&&(!v?.trim()||v.startsWith('--')))throw Error('Missing value '+k)
          options.set(k,v)
        }
        const filters=['--company','--title','--location'].map(k=>options.get(k)||'')
        if(mode==='find'&&!filters.some(Boolean)&&!options.has('--duplicates'))throw Error('Provide filters or --duplicates')
        const rows=ContactSearch.index(s,options.get('--cols')?.split(',').map(x=>Number(x)-1))
        const result=ContactSearch.select(rows,filters,options.has('--duplicates')).map(ContactSearch.project)
        const dest=options.get('--out')
        if(dest){
          if(!/\.json$/i.test(dest))throw Error('Choose a new .json file')
          fs.writeFileSync(dest,JSON.stringify(result,null,2),{flag:'wx',mode:0o600})
        }
        console.log(JSON.stringify({total:rows.length,matches:result.length,duplicateCandidates:result.filter(x=>x.groupSize>1).length,preview:result.slice(0,20)}))
      }
    }catch(e){console.error(e.message);process.exitCode=1}
  }
}
