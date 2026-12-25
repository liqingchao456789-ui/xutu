// Browser-only regression. Never authorize requests to a real chat endpoint.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base='http://127.0.0.1:43127'
const browser=await chromium.launch({
  headless:true,executablePath:process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'})
const captured=[], problems=[]
await context.route('**/*', async route=>{
  const request=route.request(),url=new URL(request.url())
  if(url.origin===base && request.method()==='POST' && url.pathname==='/api/chat'){
    captured.push(request.postDataJSON())
    return route.fulfill({status:200,json:{content:'模拟结果序号 '+captured.length}})
  }
  if(url.origin===base && request.method()==='GET' && url.pathname==='/api/status')
    return route.fulfill({status:200,json:{name:'threadmap',codex:false}})
  if(url.origin===base && request.method()==='GET' && !url.pathname.startsWith('/api/'))return route.continue()
  problems.push(request.method()+' '+url.pathname)
  return route.abort()
})
const page=await context.newPage()
page.setDefaultTimeout(4000)
page.on('pageerror',err=>problems.push(err.message))
const card=id=>page.locator('[data-card="'+id+'"]')
const inspect=page.locator('.inherit-panel')
const sheet=page.getByRole('dialog')
const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true})
const click=(name,scope=page)=>button(name,scope).click()
const wire=key=>sheet.locator('.source-menu button').filter({hasText:'单元'+key})
const toggle=source=>inspect.getByRole('switch',{name:source?'继承「单元'+source+'」':'自动继承',exact:true})
const title=name=>page.getByTitle(name,{exact:true}).filter({visible:true}).first()
let phase=''
const step=message=>{phase=message;console.log('→',message)}
const IDs=['root','A','B','C','D']
const fixture={type:'xutu-project',version:1,data:{
  nodes:IDs.map((id,i)=>({id,position:{x:[0,345,690,345,1035][i],y:[130,20,130,240,130][i]},
    data:{topic:'单元'+id,...(!i?{brief:'R_token'}:{})}})),
  edges:['A','B','C','D'].map(id=>({id:'e-root-'+id,source:'root',target:id})),
  conversations:Object.fromEntries(IDs.map(id=>[id,{nodeId:id,messages:id==='root'?[]:[
    {id:id+'1',timestamp:50,role:'user',content:id+'_token'},
    {id:id+'2',timestamp:51,role:'assistant',content:id+'_answer'},
  ]}]))
}}
async function choose(id) {
  if(await inspect.isVisible())await inspect.getByTitle('取消选择').click()
  await card(id).click()
  await inspect.locator('.inspect-head b').filter({hasText:'单元'+id}).waitFor()
}
async function wireFrom(current,other,side='接到前面'){
  await choose(current)
  await click(side,inspect)
  await wire(other).click()
}
async function add(current,other,side){
  await wireFrom(current,other,side)
  await wire(other).filter({hasText:'动态全文'}).waitFor()
  await click('完成',sheet)
}
async function edge(source,target){
  await wireFrom(target,source)
  await sheet.getByText('上下文继承',{exact:true}).waitFor()
  assert.deepEqual(await sheet.locator('.edge-names b').allTextContents(),['单元'+source,'单元'+target])
}
async function checkSwitch(source,expectedBefore){
  const sw=toggle(source)
  assert.equal(await sw.getAttribute('aria-checked'),String(expectedBefore))
  await sw.click()
  await inspect.locator('[role=switch][aria-checked="'+(!expectedBefore)+'"]').filter({visible:true}).first().waitFor()
  assert.equal(await sw.getAttribute('aria-checked'),String(!expectedBefore))
}
async function send(id,expected,extras=[]) {
  await choose(id)
  await click('进入对话',inspect)
  const count=captured.length+1
  const text='第 '+count+' 次合成输入'
  await page.getByLabel('消息内容').fill(text)
  await title('预览实际发送的上下文').click()
  const preview=await sheet.locator('.prompt pre').allTextContents()
  await sheet.getByTitle('关闭',{exact:true}).click()
  await click('发送',page.locator('.drawer'))
  await page.locator('.drawer .message').filter({hasText:'模拟结果序号 '+count}).waitFor()
  assert.equal(captured.length,count)
  const body=captured.at(-1)
  assert.equal(body.model,'mock-ui')
  assert.equal(body.endpoint,'https://mock.invalid/v1')
  assert.deepEqual(body.messages.map(m=>m.content),preview,'Preview must exactly equal the actual submitted prompt')
  assert.deepEqual(body.messages.at(-1),{role:'user',content:text})
  const contents=body.messages.map(m=>m.content).join('\n')
  const tokens=contents.match(/[ABCDR]_(token|answer)|alt_summary/g)??[]
  const required=[...expected].flatMap(key=>key==='R'?['R_token']:[key+'_token',key+'_answer'])
  assert.deepEqual(tokens.sort(),required.concat(extras).sort(),'Unexpected sources when asking '+id+': '+contents)
  await click('返回画布')
  await card(id).waitFor()
  await page.waitForTimeout(180)
  return contents
}
async function upload(){
  await title('导入、备份与设置').click()
  await click('导入对话或项目')
  await sheet.locator('input[type=file]').setInputFiles({
    name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture)),
  })
  await click('恢复为新项目',sheet)
  await card('B').waitFor()
  await page.waitForTimeout(350)
  await page.locator('header').getByTitle('模型设置').click()
  await click('兼容 API',sheet)
  await sheet.locator('input[type=url]').fill('https://mock.invalid/v1')
  await sheet.locator('input[type=text]').fill('mock-ui')
  await click('保存设置',sheet)
}
try{
  step('Load in-memory fixture, add A before B; B after A must read A, but not vice versa')
  await page.goto(base)
  await card('plan').waitFor()
  await upload()
  await add('B','A','接到前面')
  await send('A','RA')
  await send('B','RAB')
  step('Add D after B; ensure transitive A → B → D and no duplicate root')
  await add('B','D','接到后面')
  await send('D','RABD')
  step('Reverse B → D using the incoming picker. Reverse again via the edge settings')
  await wireFrom('B','D')
  await click('确认调转',sheet)
  await send('B','RABD')
  await send('D','RD')
  await edge('D','B')
  await click('调转方向',sheet)
  await click('确认调转',sheet)
  await send('D','RABD')
  step('Refuse cycle D → A and insertion of D between A and B')
  await choose('A')
  await click('接到前面',inspect)
  assert(await wire('D').isDisabled())
  assert.match(await wire('D').innerText(),/循环/)
  await click('完成',sheet)
  await edge('A','B')
  await click('插入已有会话',sheet)
  await sheet.locator('select').selectOption('D')
  assert(await button('确认插入',sheet).isDisabled())
  assert.match(await sheet.locator('.error').innerText(),/循环/)
  step('Insert C between A and B. Verify A → C → B → D, then pause input on C')
  await sheet.locator('select').selectOption('C')
  await click('确认插入',sheet)
  const prompt=await send('D','RABCD')
  assert(prompt.indexOf('A_token')<prompt.indexOf('C_token') && prompt.indexOf('C_token')<prompt.indexOf('B_token'))
  await choose('C')
  await checkSwitch('',true)
  assert(await toggle('A').isDisabled())
  await send('C','C')
  await send('D','RBCD')
  await choose('C')
  await checkSwitch('',false)
  await send('D','RABCD')
  step('Pause just A → C. Persist that and D isolation across a reload, then resume both')
  await choose('C')
  await checkSwitch('A',true)
  await send('D','RBCD')
  await choose('D')
  await checkSwitch('',true)
  await send('D','D')
  await page.getByText('已保存',{exact:true}).waitFor({state:'attached'})
  await page.reload()
  await card('C').waitFor()
  await page.waitForTimeout(350)
  await send('D','D')
  await choose('D')
  await checkSwitch('',false)
  await send('D','RBCD')
  await choose('C')
  await checkSwitch('A',false)
  await send('D','RABCD')
  step('Select one message, add a second summary path, combine them and suspend a path')
  await edge('A','C')
  await click('指定消息',sheet)
  await sheet.locator('label').filter({hasText:'A_answer'}).getByRole('checkbox').check()
  await click('保存',sheet)
  await send('D','RBCD',['A_answer'])
  await add('B','A','接到前面')
  await send('D','RABCD')
  await edge('A','B')
  await click('手写摘要',sheet)
  await sheet.locator('textarea').fill('alt_summary')
  await click('保存',sheet)
  await send('D','RBCD',['A_answer','alt_summary'])
  await choose('B')
  await checkSwitch('A',true)
  await send('D','RBCD',['A_answer'])
  await choose('B')
  await checkSwitch('A',false)
  await send('D','RBCD',['A_answer','alt_summary'])
  step('Change a wire to reference only, disable a selected link at the edge, then reactivate')
  await edge('A','B')
  await click('仅关联',sheet)
  await click('保存',sheet)
  await edge('A','C')
  await sheet.getByRole('switch',{name:'沿这条连线继承'}).click()
  await click('保存',sheet)
  await send('D','RBCD')
  await choose('C')
  await checkSwitch('A',false)
  await send('D','RBCD',['A_answer'])
  assert.deepEqual(problems,[])
  console.log('PASS '+captured.length+' mock submissions; all previews matched, no remote calls')
}catch(e){
  console.error('Failed: '+phase,problems)
  console.error((await page.locator('body').innerText()).slice(-1200))
  throw e
}finally{
  await context.close()
  await browser.close()
}
