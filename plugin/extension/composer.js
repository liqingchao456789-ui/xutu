// Loaded in the extension's isolated world. The bridge calls this only after
// the user confirms the preview. Never listen to page messages or press Enter.
;(() => {
  const unavailable = '未找到可用的 ChatGPT 输入框。请打开对话后重试，或复制预览文字。'
  const occupied = '输入框已有草稿，已保留原文。请先处理草稿或手动粘贴。'
  const uncertain = '无法确认文字是否完整填入。请先返回 ChatGPT 检查草稿，避免重复。'
  const fail = (error) => ({ ok: false, error })
  let inserting = false

  function visible(editor) {
    if (
      editor.closest('[hidden], [inert], [aria-hidden="true"]') ||
      !editor.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
      return false
    const r = editor.getBoundingClientRect()
    return (
      r.width > 0 &&
      r.height > 0 &&
      r.right > 0 &&
      r.bottom > 0 &&
      r.left < innerWidth &&
      r.top < innerHeight
    )
  }

  function composer() {
    if (window !== window.top || location.origin !== 'https://chatgpt.com' || document.hidden)
      return
    const targets = [...document.querySelectorAll('#prompt-textarea')].filter(visible)
    if (targets.length !== 1) return
    const el = targets[0]
    if (el.closest('[aria-disabled="true"], [aria-readonly="true"], [readonly], [disabled]')) return
    if (el instanceof HTMLTextAreaElement) return el.matches(':disabled') ? undefined : el
    if (el.matches('div[contenteditable]') && el.isContentEditable) return el
  }

  function empty(el) {
    if (el instanceof HTMLTextAreaElement) return el.value === ''
    // ProseMirror's empty paragraph may contain one trailing line break.
    // A mention, attachment, or even a draft made of spaces counts as content.
    if (el.textContent !== '') return false
    const line =
      el.childElementCount === 1 && el.firstElementChild.matches('p') ? el.firstElementChild : el
    return (
      !line.childElementCount ||
      (line.childElementCount === 1 && line.firstElementChild.matches('br'))
    )
  }

  function write(el, text) {
    if (el instanceof HTMLTextAreaElement) {
      // Use the native setter so controlled textareas notice the input event.
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
      setter.call(el, text)
      el.setSelectionRange(text.length, text.length)
    } else {
      // Plain DOM nodes preserve literal Markdown, blank lines and markup-like
      // input. ProseMirror observes these paragraph changes as an edit.
      const fragment = document.createDocumentFragment()
      for (const line of text.split('\n')) {
        const p = document.createElement('p')
        p.append(line || document.createElement('br'))
        fragment.append(p)
      }
      el.replaceChildren(fragment)
      const last = el.lastElementChild
      const end = last.lastChild
      if (end.nodeType === Node.TEXT_NODE) getSelection()?.collapse(end, end.length)
      else getSelection()?.collapse(last, 0)
    }
  }

  function matches(el, text) {
    if (el instanceof HTMLTextAreaElement) return el.value === text
    const lines = [...el.childNodes]
    return (
      lines.every((node) => node.nodeName === 'P') &&
      lines.map((line) => line.textContent).join('\n') === text
    )
  }

  globalThis.xutuInsertDraft = async (value) => {
    if (inserting) return fail('正在填入草稿，请稍候。')
    if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
      return fail('请先检查预览内容。')
    }
    inserting = true
    try {
      const text = value.replace(/\r\n?/g, '\n')
      const path = location.pathname
      const el = composer()
      if (!el) return fail(unavailable)
      if (!empty(el)) return fail(occupied)
      if (el instanceof HTMLTextAreaElement && el.maxLength >= 0 && text.length > el.maxLength) {
        return fail('预览文字超过输入框的长度限制，请缩小范围。')
      }

      el.focus({ preventScroll: true })
      const ready = () =>
        location.pathname === path && composer() === el && document.activeElement === el
      if (!ready()) return fail(unavailable)
      if (!empty(el)) return fail(occupied)
      const edit = { inputType: 'insertText', data: text, bubbles: true, composed: true }
      if (!el.dispatchEvent(new InputEvent('beforeinput', { ...edit, cancelable: true }))) {
        return fail('页面阻止了填入操作，请返回 ChatGPT 检查输入框。')
      }
      // Focusing the editor or handling beforeinput may restore a saved draft.
      if (!ready()) return fail(unavailable)
      if (!empty(el)) return fail(occupied)
      write(el, text)
      el.dispatchEvent(new InputEvent('input', edit))
      // Let the editor reconcile. Never retry or overwrite newer edits.
      await new Promise((resolve) => setTimeout(resolve, 60))
      return location.pathname === path && composer() === el && matches(el, text)
        ? { ok: true }
        : fail(uncertain)
    } catch {
      return fail(uncertain)
    } finally {
      inserting = false
    }
  }
})()
