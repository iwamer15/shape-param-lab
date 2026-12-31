// 面を選んだときに、その場に出る「どう変えるか」の候補
import { useEffect, useRef } from 'react'
import type { FaceSuggestions, Suggestion } from './suggest'
import type { Param } from './types'
import { Fold } from './ui'

interface Props {
  s: FaceSuggestions
  at: { x: number; y: number }
  box: { w: number; h: number }
  onChoose: (p: Param) => void
  onEdit: (id: string) => void
  onClose: () => void
}

export function FacePopup({ s, at, box, onChoose, onEdit, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const W = Math.min(320, box.w - 16)
  // 画面からはみ出さない位置に出す
  const left = Math.min(Math.max(8, at.x + 16), Math.max(8, box.w - W - 8))
  const top = Math.min(Math.max(8, at.y - 24), Math.max(8, box.h - 340))
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    ref.current?.focus({ preventScroll: true })
    return () => { if (back?.isConnected) back.focus({ preventScroll: true }) }
  }, [s.face.id])
  const item = (it: Suggestion, i: number) => (
    <button key={i} className="sl-pop-item" onClick={() => onChoose(it.make())}>
      <span className="sl-pop-title">{it.title}</span>
      <span className="sl-sub">{it.detail}</span>
    </button>
  )
  return (
    <div ref={ref} tabIndex={-1} role="dialog" aria-label={`${s.what}をどう変えるか`} className="sl-pop" style={{ left, top, width: W, maxHeight: box.h - top - 8 }}
      onPointerDown={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <div className="sl-pop-head">
        <h3>{s.what} <span className="sl-sub">面 #{s.face.id}</span></h3>
        <button className="sl-btn sl-quiet sl-icon" onClick={onClose} aria-label="閉じる" title="閉じる（Esc）">×</button>
      </div>
      {s.usedBy.length > 0 && (
        <div className="sl-stack-s">
          <span className="sl-sub">この面は、次の寸法で使っています</span>
          <div className="sl-row">{s.usedBy.map(p => <button key={p.id} className="sl-btn sl-small" onClick={() => onEdit(p.id)}>「{p.name || p.key}」を開く</button>)}</div>
        </div>
      )}
      {s.notes.map((n, i) => <p key={i} className="sl-note">{n}</p>)}
      {s.items.length > 0 && <p>{s.usedBy.length ? '別の寸法を作るなら、どう変えますか？' : 'どう変えますか？'}</p>}
      {s.items.map(item)}
      {s.more.length > 0 && <Fold title="測る基準の面を選び直す">{s.more.map(item)}</Fold>}
    </div>
  )
}
