// Called by desktop.mjs --project-links. All catalog and native calls are intercepted.
import assert from 'node:assert/strict'

export async function exerciseProjectLinks({
  page,
  card,
  projectRoot,
  button,
  enter,
  shot,
  graph,
  threads,
  bodies,
  response,
}) {
  const [a, b, c] = ['城市声景', '山野手册', '南岸影展']
  const dialog = page.getByRole('dialog')
  const tap = (name) => dialog.getByRole('button', { name, exact: true }).click()
  const chosen = (name) => dialog.getByRole('checkbox', { name, exact: true })
  const menu = async (name, command) => {
    await projectRoot(name).locator('h2').click({ button: 'right' })
    await page.getByRole('menuitem', { name: command, exact: true }).click()
  }
  const fit = async () => {
    if (await page.locator('.inherit-panel').count()) await page.getByTitle('取消选择').click()
    await page.getByTitle('适应画布', { exact: true }).click()
    await page.waitForTimeout(470)
  }
  const drag = async (name, other, direction = 'right') => {
    const h = await projectRoot(name)
      .locator('.react-flow__handle-' + direction + ':not(.proxy-port)')
      .boundingBox()
    const dest = await projectRoot(other).boundingBox()
    const point = [dest.x + dest.width / 2, dest.y + dest.height / 2]
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
    await page.mouse.down()
    await page.mouse.move(...point, { steps: 22 })
    const text = await page.locator('.link-hint').innerText({ timeout: 2000 })
    await page.mouse.up()
    return text
  }
  const order = async (first, second) => {
    await dialog.locator('.pairing b').first().waitFor()
    assert.deepEqual(await dialog.locator('.pairing b').allTextContents(), [first, second])
  }
  const dropProject = async () => {
    const box = await projectRoot(c).boundingBox()
    const mid = await page.locator('.edge-caption.shared-wire').boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(mid.x + mid.width / 2, mid.y + mid.height / 2, { steps: 30 })
    await page.getByText('松开确认插入项目').waitFor()
    await page.mouse.up()
    await dialog.locator('select').waitFor()
    assert.equal(await dialog.locator('option:checked').textContent(), c)
    assert(await dialog.getByLabel('按新顺序整理画布').isChecked())
  }
  const getEdge = async (name, other) => {
    const d = await graph()
    const root = (title) => d.nodes.find((n) => n.data.topic === title && n.data.projectRoot).id
    return d.edges.find((e) => e.source === root(name) && e.target === root(other))
  }
  const route = async (name, other, after = false) => {
    await menu(name, '连接项目')
    if (after) await tap('接到后面')
    await dialog.getByLabel('搜索项目', { exact: true }).fill(other.slice(0, 2))
    const row = dialog.locator('.source-menu button').filter({ hasText: other })
    assert.equal(await row.count(), 1)
    await row.click()
  }
  const title = threads[4].title
  const turns = []
  const original = [{ role: 'user', content: '本期手册介绍山林小径。' }]
  const target = { ...threads[4], busy: false, messages: original }
  await page.route('**/api/codex/sync', (route) => {
    if (route.request().postDataJSON().id !== target.id) return route.fallback()
    bodies.push(target.id)
    return route.fulfill({ json: { thread: target } })
  })
  await page.route('**/api/codex/read', (route) => {
    const { ids } = route.request().postDataJSON()
    if (ids.some((id) => !bodies.includes(id) || ![target.id, threads[0].id].includes(id)))
      return route.fallback()
    return route.fulfill({
      json: {
        threads: ids.map((id) =>
          id === target.id
            ? target
            : {
                ...threads[0],
                busy: false,
                messages: [{ role: 'user', content: '录音时间为早上七点。' }],
              },
        ),
      },
    })
  })
  await page.route('**/api/codex/turn', (route) => {
    const payload = route.request().postDataJSON()
    turns.push(payload)
    target.messages = [
      ...original,
      { role: 'user', content: payload.prompt },
      { role: 'assistant', content: '测试回执已写回。' },
    ]
    return route.fulfill({ json: { thread: target } })
  })
  const approved = threads[0].title
  const note = '声音标注约定'
  await card(title).waitFor()
  await enter(threads[4].id)
  await page.waitForTimeout(450)
  const checkSelection = async (t) => {
    const mark = page.locator('.inherit-panel .inspect-head b')
    await mark.filter({ hasText: t.title }).waitFor()
    assert.equal(await page.locator('.drawer').count(), 0)
    assert.equal(await page.locator('.native-back').getAttribute('data-thread'), t.id)
    assert.equal(await page.locator('[data-codex-current] h3').innerText(), title)
    assert.deepEqual(bodies, [])
    await page.getByTitle('取消选择').click()
  }
  await page.locator('[data-tree-node]').filter({ hasText: threads[5].title }).click()
  await checkSelection(threads[5])
  await page.locator('.nav-search').click()
  await page.locator('.finder input').fill(threads[1].title)
  await page.locator('.finder .result').filter({ hasText: threads[1].title }).click()
  await checkSelection(threads[1])
  await button('列表').click()
  await page.locator('.list-page .result').filter({ hasText: threads[8].title }).click()
  await checkSelection(threads[8])
  console.log('PASS tree, title search and list select a card and keep the original Codex marker')
  await fit()
  await menu(a, '编辑项目')
  await dialog.getByLabel('项目说明').fill('收录沿江街区的环境音，记录采集日期和地点。')
  await tap('保存')
  await menu(a, '新建记忆块')
  await dialog.getByLabel('记忆标题').fill(note)
  await dialog.getByLabel('记忆正文').fill('人声片段需先征得同意。')
  await tap('保存记忆')
  await page.waitForTimeout(510)
  await fit()
  await shot('projects-ready', 100)
  assert.match(await drag(a, b), /松开选择共享内容/)
  await order(a, b)
  assert.equal(await dialog.getByRole('checkbox', { checked: true }).count(), 0)
  await tap('取消')
  assert.equal(await getEdge(a, b), undefined)
  assert.match(await drag(b, a, 'left'), /松开选择共享内容/)
  await order(a, b)
  await chosen(approved).check()
  const search = dialog.getByLabel('搜索要共享的会话或记忆')
  await search.fill('标注')
  assert.equal(await dialog.getByRole('checkbox').count(), 1)
  await chosen(note).check()
  await search.fill('')
  assert.equal(await chosen(approved).isChecked(), true)
  await search.blur()
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await shot('project-sharing', 100)
  await tap('连接项目')
  await page.locator('.shared-wire').filter({ hasText: '项目共享' }).first().waitFor()
  assert.deepEqual(bodies, [])
  await card(title).click()
  const panel = page.locator('.inherit-panel')
  await panel.getByText(approved, { exact: true }).waitFor()
  assert.match(await panel.locator('.summaryline').innerText(), /4 个来源/)
  assert.match(await panel.locator('.summaryline').innerText(), /1 个待载入/)
  for (const width of [1140, 1440]) {
    await page.setViewportSize({ width, height: 960 })
    assert(
      await panel.locator('.direct-actions').evaluate((el) => el.scrollWidth <= el.clientWidth),
    )
  }
  assert.equal(await panel.getByText(note, { exact: true }).count(), 1)
  assert.equal(await panel.getByText(threads[1].title, { exact: true }).count(), 0)
  assert.deepEqual(bodies, [])
  await page.locator('.toast').waitFor({ state: 'hidden' })
  await shot('project-sources', 120)
  if (process.argv.includes('--context')) {
    const { exerciseContext } = await import('./context.mjs')
    return exerciseContext({page,card,button,shot,target,threads,bodies,turns})
  }
  await button('预览').click()
  const prompt = dialog.locator('.prompt pre')
  await prompt.waitFor()
  const sent = await prompt.textContent()
  assert.match(sent, /早上七点/)
  assert.match(sent, /收录沿江/)
  assert.match(sent, /人声片段/)
  assert(!sent.includes(threads[1].title))
  assert.deepEqual([...new Set(bodies)], [threads[0].id])
  await dialog.getByTitle('关闭', { exact: true }).click()
  assert.deepEqual(turns, [])
  await button('画布内聊').click()
  await page.locator('.drawer').getByText(original[0].content, { exact: true }).waitFor()
  const question = '请为这条路线添加声音提示。'
  await page.getByLabel('消息内容', { exact: true }).fill(question)
  await page.getByTitle('预览发送到 Codex 的内容', { exact: true }).click()
  const preview = await prompt.textContent()
  assert.equal(preview, sent.replace('（尚未输入问题）', question))
  await dialog.getByTitle('关闭', { exact: true }).click()
  await button('发送到 Codex').click()
  await page.locator('.drawer').getByText('测试回执已写回。', { exact: true }).waitFor()
  assert.deepEqual(turns, [{ id: target.id, prompt: preview, expected: original }])
  assert.deepEqual([...new Set(bodies)], [threads[0].id, target.id])
  await page.keyboard.press('Escape')
  await page.locator('.drawer').waitFor({ state: 'hidden' })
  console.log(
    'PASS project grant preview equals the exact mock native turn, no other session read or written',
  )
  await fit()
  assert.equal((await getEdge(a, b)).data.projectItems.length, 2)
  await page.locator('.edge-caption').filter({ hasText: '项目共享' }).click()
  await dialog.getByRole('switch', { name: '启用项目共享' }).click()
  await tap('保存设置')
  await page.locator('.edge-caption').filter({ hasText: '已暂停' }).waitFor()
  await card(title).click()
  await panel.waitFor()
  assert.equal(await panel.getByText(approved, { exact: true }).count(), 0)
  await fit()
  await route(b, a)
  assert.equal(await chosen(note).isChecked(), true)
  await dialog.getByRole('switch', { name: '启用项目共享' }).click()
  await tap('保存设置')
  await page.waitForTimeout(340)
  await Promise.all([response(), page.reload()])
  await card(title).waitFor()
  await enter(threads[4].id)
  await page.waitForTimeout(450)
  await fit()
  assert.equal((await getEdge(a, b)).data.projectItems.length, 2)
  await route(b, c, true)
  await order(b, c)
  await tap('连接项目')
  await page.waitForTimeout(250)
  assert.deepEqual((await getEdge(b, c)).data.projectItems, [])
  assert.match(await drag(c, a), /循环/)
  await card(threads[8].title).click()
  await panel.waitFor()
  assert.equal(await panel.getByText(approved, { exact: true }).count(), 0)
  assert.equal(await panel.getByText(note, { exact: true }).count(), 0)
  await fit()
  await route(c, b)
  await tap('断开连线')
  await page.waitForTimeout(300)
  const beforeDrag = await graph()
  await dropProject()
  await tap('取消')
  await page.waitForTimeout(350)
  assert.deepEqual(
    (await graph()).nodes.map((n) => n.position),
    beforeDrag.nodes.map((n) => n.position),
  )
  assert.equal((await getEdge(a, b)).data.projectItems.length, 2)
  await route(b, a)
  await tap('调转方向')
  await tap('确认调转')
  await page.waitForTimeout(340)
  assert.deepEqual((await getEdge(b, a)).data.projectItems ?? [], [])
  await route(a, b)
  await tap('插入已有项目')
  await dialog.locator('select').selectOption({ label: c })
  await tap('取消')
  await dialog.getByTitle('关闭', { exact: true }).click()
  await dropProject()
  await tap('确认插入')
  await page.waitForTimeout(620)
  assert(await getEdge(b, c))
  assert(await getEdge(c, a))
  assert.equal(await getEdge(b, a), undefined)
  const arranged = (await graph()).nodes
    .filter((n) => n.data.projectRoot)
    .sort((u, v) => u.position.y - v.position.y)
  assert.deepEqual(
    arranged.map((n) => n.data.topic),
    [b, c, a],
  )
  await shot('project-stack')
  for (const name of [b, c, a]) {
    const bounds = await projectRoot(name).boundingBox()
    assert(bounds.y > 92 && bounds.y + bounds.height < 926)
  }
  assert.equal(await page.locator('.drawer').count(), 0)
  assert.deepEqual([...new Set(bodies)], [threads[0].id, target.id])
  assert.equal(turns.length, 1)
  console.log(
    'PASS project drag both ways, search, explicit grants, private native preview, pause, persistence, cycles, reverse and insert',
  )
}
