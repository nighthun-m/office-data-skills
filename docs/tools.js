'use strict'
// 纯本地计算，网页和回归测试共用。
const OfficeTools = (() => {
  function check(condition, message) {
    if (!condition) throw Error(message)
  }

  // 记录起始行，保留被引号包裹的换行和转义引号。
  function csv({name, text}) {
    const rows = []
    let line = 1, start = 1, fields = [], value = '', state = 'start'
    for (let i = 0; i <= text.length; i++) {
      const c = i === text.length ? '\n' : text[i]
      const eol = c === '\r' || c === '\n'
      if (state === 'quoted') {
        if (c === '"') {
          if (text[i+1] === '"') { value += '"'; i++ }
          else state = 'closed'
        } else {
          if (eol && !(c === '\n' && text[i-1] === '\r')) line++
          value += c
        }
      } else if (c === ',' || eol) {
        if (c === ',' || state !== 'start' || fields.length) fields.push(value)
        value = ''
        state = 'start'
        if (eol) {
          if (fields.length) rows.push({fields, line:start})
          else check(start > 1, name+' 首行必须是列名')
          fields = []
          if (c === '\r' && text[i+1] === '\n') i++
          start = ++line
        }
      } else if (state === 'start' && c === '"') state = 'quoted'
      else {
        check(state !== 'closed' && c !== '"', name+' 第 '+line+' 行引号格式有误')
        value += c
        state = 'text'
      }
    }
    check(state !== 'quoted', name+' 第 '+start+' 行引号未闭合')
    const head = rows.shift()?.fields.map(x=>x.trim())
    check(head?.length && head.every(Boolean) && new Set(head).size === head.length, name+' 列名为空或重复')
    for (const r of rows) check(r.fields.length === head.length, name+' 第 '+r.line+' 行列数与表头不一致')
    return {head, rows, name}
  }

  function merge(files) {
    check(files.length >= 2,'请一次选择至少两份 CSV 文件。')
    check(new Set(files.map(f=>f.name.toLowerCase())).size === files.length,'存在同名文件，请先区分文件名。')
    const tables = files.map(csv)
    const columns = tables[0].head
    check(!columns.some(x=>['_source','_line'].includes(x)), '表内已有来源列，请核对是否选中了旧的合并结果。')
    const rows = []
    for (const {head, name, rows:records} of tables) {
      const order = columns.map(x=>head.indexOf(x))
      check(head.length === columns.length && !order.includes(-1), name+' 列名与首份文件不一致，请核对。')
      for (const r of records) rows.push([...order.map(i=>r.fields[i]),name,r.line])
    }
    return {head:[...columns,'_source','_line'],rows, summary:'已合并 '+files.length+' 份文件，共 '+rows.length+' 行，未去重。'}
  }

  function money(n) {
    const v = n < 0n ? -n : n
    return (n < 0n ? '-' : '')+String(v/100n)+'.'+String(v%100n).padStart(2,'0')
  }

  function totals(file, group, amount) {
    const {head, rows, name} = csv(file)
    const g = head.indexOf(group), a = head.indexOf(amount)
    check(g >= 0 && a >= 0 && a !== g, name+' 请按表头填写不同的分组和金额列名。')
    check(rows.length, name+' 没有明细，请核对导出范围。')
    const values = new Map()
    for (const {fields,line} of rows) {
      const key = fields[g].trim(), raw = fields[a].trim()
      check(key && /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw),
        name+' 第 '+line+' 行分组为空或金额有误，请用最多两位小数的数字。')
      const [whole,part=''] = raw.replaceAll(',','').split('.')
      const cents = BigInt(whole+part.padEnd(2,'0'))
      values.set(key,(values.get(key)||0n)+cents)
    }
    return values
  }

  function month(files, group, amount) {
    check(files.length === 2,'请分别选择上期和本期文件。')
    const [prev,now] = files.map(f=>totals(f,group,amount))
    const keys = [...new Set([...prev.keys(),...now.keys()])].sort()
    let plus=0n, minus=0n, sum=0n
    const rows = keys.map(key=>{
      const a = prev.get(key)||0n, b = now.get(key)||0n, diff = b-a
      if (diff > 0n) plus += diff
      else minus += diff
      sum += a
      return {size:diff<0n?-diff:diff, record:[key,!prev.has(key)?'本期新增':!now.has(key)?'本期未出现':'持续',money(a),money(b),money(diff)]}
    }).sort((a,b)=>a.size===b.size?0:a.size>b.size?-1:1).map(x=>x.record)
    const net = plus + minus
    return {head:['分组','出现情况','上期','本期','变动'],rows,
      summary:'上期 '+money(sum)+'　 本期 '+money(sum+net)+'　 净变动 '+money(net)+'\n增加合计 '+money(plus)+'　减少合计 '+money(minus)}
  }

  function parseLine(line) {
    const data = JSON.parse(line)
    // 在原文中检查同一对象的重复键，避免 JSON.parse 静默覆盖。
    const stack = []
    for (const [token] of line.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
      if (token === '{') stack.push(new Set())
      else if (token === '}') stack.pop()
      else if (token.endsWith(':')) {
        const key = JSON.parse(token.slice(0,-1))
        const seen = stack[stack.length-1]
        check(!seen.has(key),'重复键')
        seen.add(key)
      }
    }
    return data
  }

  function kind(obj,path) {
    for (const part of path.split('.')) {
      if (Array.isArray(obj) && /^\d+$/.test(part)) {
        if (part.length>10 || Number(part)>=obj.length) return '数组越界'
        obj = obj[Number(part)]
      } else if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        if (!Object.prototype.hasOwnProperty.call(obj,part)) return '字段缺失'
        obj = obj[part]
      } else return '父级类型错误'
    }
    if (obj === null) return '空值 null'
    if (typeof obj === 'string' && !obj.trim()) return '空白字符串'
    if (Array.isArray(obj)) return '数组'
    return {number:'数字',string:'字符串',boolean:'布尔值',object:'对象'}[typeof obj]
  }

  function audit(file,paths) {
    check(file,'请选择一份 JSONL 文件。')
    check(paths.length && new Set(paths).size===paths.length && paths.every(k=>k.split('.').every(Boolean)), '请填写字段路径，路径不能重复或含空段。')
    const stats = paths.map(()=>new Map()), invalid = {count:0, lines:[]}
    const lines = file.text.split(/\r\n?|\n/)
    if (lines[lines.length-1]==='') lines.pop()
    check(lines.length,'文件为空。')
    function add(count,i) {
      count.count++
      if (count.lines.length<5) count.lines.push(i+1)
    }
    lines.forEach((line,i)=>{
      let item
      try {item=parseLine(line)} catch {add(invalid,i);return}
      paths.forEach((path,k)=>{
        const key = kind(item,path)
        if (!stats[k].has(key)) stats[k].set(key,{count:0,lines:[]})
        add(stats[k].get(key),i)
      })
    })
    const rows = stats.flatMap((group,k)=>[...group].map(([key,v])=>[paths[k],key,v.count,v.lines.join('、')]))
    if (invalid.count) rows.push(['整行','解析异常',invalid.count,invalid.lines.join('、')])
    return {head:['字段','检查结果','行数','示例行号（最多 5 个）'],rows,summary:'共 '+lines.length+' 行，解析异常 '+invalid.count+' 行。每个字段单独统计。'}
  }

  function output({head,rows}) {
    return '\ufeff'+[head,...rows].map(r=>r.map(s=>'"'+String(s).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n'
  }
  return {merge,month,audit,output}
})()
if (typeof module!=='undefined') module.exports=OfficeTools
