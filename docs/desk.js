'use strict'
const $ = id=>document.getElementById(id)
if (location.protocol==='file:') {
  $('offline').hidden=true
  $('offline').closest('header').querySelector('small').textContent='离线版　/　可断网使用'
}
const prompts = [
  '按单号核对所附应收和实收两张 Excel，标出漏单、金额差异和分次收款，保留原行号，导出新的 Excel 明细。',
  '检查所附 Excel 通讯录中的整行重复记录，保留每条原始行号，不删除联系人。',
  '把所附 CSV 按列名合并，保留文件名和原始行号，列名不一致就停下告诉我。',
  '按部门对比上期和本期两份 CSV 的收入，列出增加、减少和单边出现的部门，导出明细。',
  '检查所附 JSONL 日志里的 items.0.price，统计缺失、空值、越界和类型，给出行号，不展示原值。'
]
function promptText() {
  $('prompt').textContent='请用办公数据工具箱（office-data-helper），'+prompts[$('scene').selectedIndex]
  $('copy').textContent='复制提问'
}
$('scene').onchange=promptText
promptText()
function copyFrom(button,source,success) {
  $(button).onclick=async()=>{
    try {await navigator.clipboard.writeText($(source).textContent);$(button).textContent=success}
    catch {window.getSelection().selectAllChildren($(source));$(button).textContent='文字已选中，请手动复制'}
  }
}
copyFrom('copy','prompt','已复制，到对话框粘贴即可')
const cases=[
  '每月两份 Excel，各约 3000 行。虚构订单 A 应收 100 元，分两次到账 60 元和 39 元，另有手续费 1 元。请按单号汇总，列出实收 99 元、手续费 1 元、扣费后差异 0 元，并保留两条收款行号。',
  '每周合并 5 份 CSV。南店表头是“货号、数量”，北店是“销量、商品编码”。虚构货号 001 在两店分别卖出 3 件和 2 件。请统一列名，保留前导零和来源，汇总显示 001 共 5 件。',
  '每月对比两份部门收入表。虚构示例中，甲部上月 100 元、本月 130 元，乙部仅在上月出现。请列出甲部增加 30 元，乙部标为本期缺报待核，单独列出未匹配项。'
]
function updateCase() {
  $('fitExample').textContent=cases[$('fitScene').selectedIndex]
  $('copyFit').textContent='复制需求示例'
}
$('fitScene').onchange=updateCase
updateCase()
copyFrom('copyFit','fitExample','已复制，请按实际规则改写')

const configs={
  merge:['合并多份表格','选择列名相同的逗号分隔 CSV，顺序可不同。浏览器版总计最多 10 MB。','合并结果',2],
  month:['比较两期月报','选两份 UTF-8 CSV，按表头修改列名。只比较同币种同口径的金额，先去掉合计行。缺席期暂按零计算，请核实是否漏报。总计最多 10 MB。','月报变动',3],
  audit:['检查日志字段','选择 UTF-8 JSONL，每行一个 JSON，路径中的 0 表示数组第一项。空白行、重复键、非法 JSON 都计入解析异常。最多 10 MB。','日志检查',4]
}
let active, generation=0, url
function clearReport() {
  generation++
  if (url) URL.revokeObjectURL(url)
  $('download').removeAttribute('href')
  $('status').textContent=''
  $('status').className=''
  $('result').hidden=true
  document.querySelector('table').replaceChildren()
}
function navigate() {
  const name=location.hash.slice(1)
  if (!Object.hasOwn(configs,name)) {
    if (name==='workbuddy') $('workbuddy').scrollIntoView()
    return
  }
  if (name!==active) {
    $('task').reset()
    active=name
    $('workspace').hidden=false
    for (const key of Object.keys(configs)) $(key).hidden=key!==name
    const [title,hint,,index]=configs[name]
    $('tool').textContent=title
    $('help').textContent=hint
    $('scene').selectedIndex=index
    promptText()
  }
  $('workspace').scrollIntoView()
}
$('task').onreset=clearReport
$('task').oninput=clearReport
$('task').onchange=clearReport
window.addEventListener('hashchange',navigate)
for(const card of document.querySelectorAll('.card')) card.addEventListener('click',e=>{
  if(card.hash && card.hash===location.hash) {e.preventDefault();navigate()}
})
navigate()

function sample() {
  if (active==='merge') return OfficeTools.merge([{name:'南店.csv',text:'编号,备注\n001,自提'},{name:'北店.csv',text:'备注,编号\n配送,002'}])
  if (active==='month') return OfficeTools.month([{name:'上期',text:'部门,收入\n甲,1000\n乙,130'},{name:'本期',text:'部门,收入\n甲,1030\n丙,100'}],'部门','收入')
  return OfficeTools.audit({text:'{"items":[{"price":0}]}\n{"items":[]}\n{"items":[{"price":null}]}\n{}'},['items.0.price'])
}
async function readFiles() {
  const files=active==='merge'?[...$('many').files]:active==='month'?[$('before').files[0],$('after').files[0]]:[$('logs').files[0]]
  if(!files.length || files.some(f=>!f)) throw Error('请先选好文件，也可以点「用示例试一次」。')
  if(files.reduce((n,f)=>n+f.size,0)>10*1024*1024) throw Error('文件总计超过 10 MB，请缩小范围或使用技能包。')
  const decoder=new TextDecoder(active==='merge'?$('encoding').value:'utf-8',{fatal:true})
  return Promise.all(files.map(async f=>{
    const bytes=await f.arrayBuffer()
    try {return {name:f.name,text:decoder.decode(bytes)}}
    catch {throw Error(f.name+' 编码无法识别，请检查文件格式或另存为 UTF-8。')}
  }))
}
function render(data,demo) {
  const table=document.querySelector('table')
  for(const [i,row] of [data.head,...data.rows.slice(0,50)].entries()) {
    const tr=table.insertRow()
    for(const cell of row.slice(0,30)) {
      const el=document.createElement(i===0?'th':'td')
      el.textContent=String(cell).slice(0,200)
      tr.append(el)
    }
  }
  $('status').textContent=(demo?'虚构示例（未使用你的文件）\n':'')+data.summary
  $('note').textContent='预览最多 50 行、30 列，每格最多 200 字。下载包含全部结果。CSV 保留原值，请用 Excel 的「从文本/CSV」将编号和不可信内容按文本导入，避免丢失前导零或执行公式。'
  $('result').hidden=false
  url=URL.createObjectURL(new Blob([OfficeTools.output(data)],{type:'text/csv;charset=utf-8'}))
  $('download').href=url
  $('download').download=(demo?'示例-':'')+configs[active][2]+'.csv'
  $('download').textContent=demo?'下载示例结果':'下载完整结果 CSV'
  $('status').scrollIntoView({block:'nearest'})
}
async function run(demo) {
  clearReport()
  const id=generation
  try {
    if(demo) return render(sample(),true)
    $('status').textContent='正在读取本地文件…'
    const files=await readFiles()
    if (generation!==id) return
    const data=active==='merge'?OfficeTools.merge(files):active==='month'?
      OfficeTools.month(files,$('group').value.trim(),$('amount').value.trim()):
      OfficeTools.audit(files[0],$('keys').value.trim().split(/\s+/))
    render(data,false)
  } catch(err) {
    if (generation!==id) return
    $('status').className='error'
    $('status').textContent=err.message
  }
}
$('demo').onclick=()=>run(true)
$('task').onsubmit=e=>{e.preventDefault();run(false)}
