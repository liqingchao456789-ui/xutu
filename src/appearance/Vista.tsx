import { memo, useLayoutEffect, useRef } from 'react'
import { paintVista } from './paintVista'
import type { Theme } from './settings'

// Resizing the window stretches the existing bitmap until the resize settles.
// Paint once more at its final resolution, never during ordinary pan/zoom.
export const Vista = memo(function Vista({
  theme,
  preview = false,
}: {
  theme: Theme
  preview?: boolean
}) {
  const image = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const element = image.current!
    const draw = () => paintVista(element, theme, preview)
    draw()
    let timer = 0
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = window.setTimeout(draw, 120)
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      clearTimeout(timer)
    }
  }, [theme, preview])
  return <canvas className="vista-art" ref={image} aria-hidden="true" />
})

export const Atmosphere = memo(function Atmosphere({
  theme,
  original,
}: {
  theme: Theme
  original: boolean
}) {
  if (theme === 'paper' || theme === 'prism')
    return (
      <div className="air" data-air={theme}>
        <i className="drift" />
        <i className="drift" />
        <i className="drift" />
      </div>
    )
  return (
    <div className="air" data-air={theme}>
      <i className="mist" />
      <i className="mist back" />
      <i className="waterlight" />
      <i className="waterlight back" />
      {theme === 'night' ? (
        <>
          <i className="starlight" />
          <i className="starlight back" />
          <i className="meteor" />
        </>
      ) : (
        <>
          <i className="leaf" />
          <i className="leaf back" />
        </>
      )}
      {!original && (
        <div className="skiff">
          <i className="hull" />
          <i className="sail" />
          <i className="second-sail" />
          <i className="wake" />
        </div>
      )}
    </div>
  )
})
