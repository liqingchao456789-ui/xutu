// node tests/browser/combined.mjs  (optional BASE_URL=http://127.0.0.1:43127)
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:43127')
assert(['127.0.0.1','localhost'].includes(base.hostname))
const browser = await chromium.launch({
  headless: true, executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})

async function test(width,height) {
  const context = await browser.newContext({viewport:{width,height}, serviceWorkers:'block'})
  const page = await context.newPage()
  page.setDefaultTimeout(4500)
  const problems = []
  page.on('pageerror', e=>problems.push(e.message))
  await context.route('**/*', route=>{
    const request=route.request()
    const url=new URL(request.url())
    if (['data:', 'blob:'].includes(url.protocol)) return route.continue()
    if (url.origin!==base.origin || request.method()!=='GET' || url.pathname==='/api/chat') {
      problems.push('Blocked: '+request.method()+' '+url.pathname)
      return route.abort()
    }
    return route.continue()
  })
  let phase=''
  const step = text=>{ phase=text; console.log('['+width+'×'+height+'] '+phase) }
  const card=page.locator('[data-card="plan"]')
  const pane=page.locator('.react-flow__pane')
  const viewport=page.locator('.react-flow__viewport')
  const drawer=page.locator('.drawer')
  const inspector=page.locator('.inherit-panel')
  const dialog=page.getByRole('dialog')
  const title=text=>page.getByTitle(text,{exact:true}).filter({visible:true}).first()
  const button=name=>page.getByRole('button',{name,exact:true}).first()
  const transform=()=>viewport.evaluate(el=>el.style.transform)
  const matrix=()=>viewport.evaluate(el=>{
    const m=new DOMMatrix(getComputedStyle(el).transform)
    return {x:m.e,y:m.f,zoom:m.a}
  })
  const ids=()=>page.locator('[data-card]').evaluateAll(cards=>cards.map(c=>c.dataset.card))
  const note='QA-'+width+' 查找本机记录'
  async function chatOnly(){
    await drawer.waitFor()
    await drawer.locator('.history').waitFor()
    assert.equal(await page.locator('.react-flow__node').count(),0,'Canvas nodes should be unmounted in conversation mode')
  }
  async function expectMap(expected){
    await card.waitFor()
    await page.waitForTimeout(400)
    assert.equal(await drawer.isVisible(),false)
    assert.equal(await transform(),expected,'Lost pan or zoom on return')
  }
  async function inspectAndOpen(point,expected){
    const hit=()=>page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('[data-card]')?.dataset.card,point)
    assert.equal(await hit(),'plan','The intended click must hit the plan node')
    await page.mouse.click(point.x,point.y)
    await inspector.waitFor()
    await page.waitForTimeout(400)
    assert(!(await drawer.isVisible()),'A single click opened the conversation')
    assert((await inspector.innerText()).trim().length>0,'Empty inheritance panel')
    assert.equal(await transform(),expected,'Inspecting a card moved the canvas')
    assert.equal(await hit(),'plan','The inspector covered the selected card at the click point')
    await page.mouse.dblclick(point.x,point.y,{delay:55})
    await chatOnly()
  }
  try {
    step('Zoom and pan over empty canvas')
    await page.goto(base.href)
    await card.waitFor()
    await page.waitForTimeout(500)
    const initial=await matrix()
    await title('放大').click()
    await page.waitForTimeout(350)
    const beforePan=await matrix()
    assert(beforePan.zoom>initial.zoom,'Zoom-in did not increase zoom')
    const box=await pane.boundingBox()
    const plan=await card.boundingBox()
    assert(box && plan)
    // Put the card left of a possible right-hand inspector and above a mobile sheet.
    const dx=Math.round(box.x+box.width*0.48-(plan.x+plan.width/2))
    const dy=width<500 ? -93 : -29
    const start=await pane.evaluate((el,{dx,dy})=>{
      const rect=el.getBoundingClientRect()
      for (let fy=.1;fy<.95;fy+=.07) for (let fx=.88;fx>.1;fx-=.07){
        const x=Math.round(rect.x+rect.width*fx)
        const y=Math.round(rect.y+rect.height*fy)
        if (x+dx<rect.x+15 || y+dy<rect.y+15) continue
        if (document.elementFromPoint(x,y)===el) return {x,y}
      }
    },{dx,dy})
    assert(start,'No exposed blank canvas to start pan')
    await page.mouse.move(start.x,start.y)
    await page.mouse.down()
    await page.mouse.move(start.x+dx,start.y+dy,{steps:18})
    await page.mouse.up()
    await page.waitForTimeout(250)
    const afterPan=await matrix()
    assert(Math.abs(afterPan.x-beforePan.x-dx)<2 && Math.abs(afterPan.y-beforePan.y-dy)<2,
      'Unexpected pan '+JSON.stringify({dx,dy,beforePan,afterPan}))
    assert.equal(afterPan.zoom,beforePan.zoom)
    const expected=await transform()
    const boxAfter=await card.boundingBox()
    assert(boxAfter)
    const point={x:Math.floor(boxAfter.x+boxAfter.width*.42),y:Math.floor(boxAfter.y+boxAfter.height*.47)}
    step('Inspect, double-click at identical coordinates, save a local note and return')
    await inspectAndOpen(point,expected)
    await page.getByLabel('消息内容',{exact:true}).fill(note)
    await button('记录').click()
    await drawer.locator('.message').filter({hasText:note}).waitFor()
    await button('返回画布').click()
    await expectMap(expected)
    step('Escape from conversation preserves exact transform '+expected)
    await page.mouse.dblclick(point.x,point.y,{delay:55})
    await chatOnly()
    await page.keyboard.press('Escape')
    await expectMap(expected)

    step('Search for the saved note using Ctrl+K')
    await page.keyboard.press('Control+k')
    const q=page.getByLabel('搜索会话',{exact:true}).filter({visible:true}).first()
    await q.fill(note)
    await page.locator('.result').filter({hasText:note}).first().waitFor()
    await q.press('Enter')
    await chatOnly()
    await drawer.locator('.message.found').filter({hasText:note}).waitFor()
    await button('返回画布').click()
    await expectMap(expected)

    step('Check menu actions and close without touching files')
    await title('导入、备份与设置').click()
    for (const name of ['导入对话或项目','导出项目备份','模型设置','使用帮助']) {
      await page.locator('.dropdown').getByRole('button',{name,exact:true}).first().waitFor()
    }
    await page.keyboard.press('Escape')

    step('Change a visible wire to reference-only')
    await title('适应画布').click()
    await page.waitForTimeout(400)
    const wire=await page.locator('.react-flow__edge-path').evaluateAll(paths=>{
      for (const p of paths) for (const fraction of [.5,.33,.67,.2,.8]){
        const pt=p.getPointAtLength(p.getTotalLength()*fraction).matrixTransform(p.getScreenCTM())
        const edge=document.elementFromPoint(pt.x,pt.y)?.closest('.react-flow__edge')
        if (edge && edge===p.closest('.react-flow__edge')) return {x:pt.x,y:pt.y}
      }
    })
    assert(wire,'No visible wire')
    await page.mouse.click(wire.x,wire.y)
    await dialog.getByRole('button',{name:'仅关联',exact:true}).click()
    await dialog.getByRole('button',{name:'保存',exact:true}).click()
    await page.locator('.edge-caption').filter({hasText:'仅关联'}).waitFor()

    step('Add a session and check the saved project after reload')
    const before=await ids()
    await title('从项目起点新建会话').click()
    await chatOnly()
    await page.getByLabel('消息内容',{exact:true}).fill('QA-'+width+' 新会话')
    await button('记录').click()
    await drawer.locator('.message').filter({hasText:'QA-'+width+' 新会话'}).waitFor()
    await button('返回画布').click()
    await card.waitFor()
    assert.equal((await ids()).length,before.length+1)
    await page.getByText('已保存',{exact:true}).waitFor({state:'attached'})
    assert.equal(await page.locator('.storage-error').count(),0)
    await page.reload()
    await card.waitFor()
    assert.equal((await ids()).length,before.length+1)
    await page.locator('.edge-caption').filter({hasText:'仅关联'}).waitFor()
    assert.deepEqual(problems,[])
    step('PASS')
  }catch(e){
    console.error('FAIL '+width+'×'+height+' '+phase,problems)
    console.error((await page.locator('body').innerText()).slice(-800))
    throw e
  }finally{await context.close()}
}

try{
  const failures=[]
  for (const [w,h] of [[1440,900],[980,720],[390,844]]){
    try { await test(w,h) }
    catch(e){ failures.push(e);console.error(e.message) }
  }
  if(failures.length)throw new AggregateError(failures,'Combined layout QA failed')
}finally{ await browser.close() }
