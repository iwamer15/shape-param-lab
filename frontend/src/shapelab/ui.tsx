// 画面で共通に使う小さな部品（数値の入力・折りたたみ・確認）
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { fmt } from './util'

/** 数値の入力。打っている途中は空欄や範囲外でもそのまま見せ、正しい値になったときだけ反映する */
export function NumInput({ value, onChange, min, max, step, int, disabled, label, id }: {
  value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; int?: boolean
  disabled?: boolean; label?: string; id?: string
}) {
  const shown = Number.isFinite(value) ? fmt(value) : ''
  const [text, setText] = useState(shown)
  // 外から変わったとき（スライダー・ドラッグ・元に戻す）だけ書き換える
  useEffect(() => { setText(t => (t.trim() !== '' && fmt(Number(t)) === shown ? t : shown)) }, [shown])
  const check = (t: string): string | null => {
    const n = Number(t)
    if (t.trim() === '' || !Number.isFinite(n)) return '数値を入れてください'
    if (int && !Number.isInteger(n)) return '整数で入れてください'
    if (min !== undefined && n < min) return `${fmt(min)} 以上にしてください`
    if (max !== undefined && n > max) return `${fmt(max)} 以下にしてください`
    return null
  }
  const bad = disabled ? null : check(text)
  return (
    <span className="sl-field">
      <input id={id} className="sl-input sl-num" type="number" aria-label={label} aria-invalid={!!bad} value={text} disabled={disabled} min={min} max={max} step={step ?? 'any'}
        onChange={e => { setText(e.target.value); if (!check(e.target.value)) onChange(Number(e.target.value)) }}
        onBlur={() => { if (bad) setText(shown) }} />
      {bad && <span className="sl-field-err">× {bad}</span>}
    </span>
  )
}

export function Fold({ title, note, open, children }: { title: string; note?: string; open?: boolean; children: ReactNode }) {
  const [initial] = useState(open)
  return (
    <details className="sl-fold" open={initial}>
      <summary>{title}{note && <small>{note}</small>}</summary>
      <div className="sl-fold-body">{children}</div>
    </details>
  )
}

/** 戻せない操作の確認・名前の入力。Esc か「やめる」で閉じる */
export function Dialog({ title, action, danger, disabled, onOk, onClose, children }: {
  title: string; action: string; danger?: boolean; disabled?: boolean; onOk: () => void; onClose: () => void; children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    ref.current?.showModal()
    return () => back?.focus?.()
  }, [])
  return (
    <dialog ref={ref} className="sl-dialog" aria-label={title} onCancel={e => { e.preventDefault(); onClose() }}>
      <form className="sl-stack" onSubmit={e => { e.preventDefault(); if (!disabled) onOk() }}>
        <h2>{title}</h2>
        {children}
        <div className="sl-dialog-end">
          <button type="button" className="sl-btn" autoFocus={danger} onClick={onClose}>やめる</button>
          <button type="submit" className={`sl-btn ${danger ? 'sl-danger' : 'sl-primary'}`} disabled={disabled}>{action}</button>
        </div>
      </form>
    </dialog>
  )
}

/** 押したボタンが消えるなどして、キーボードの居場所がなくなったか */
export const lostFocus = () => !document.activeElement || document.activeElement === document.body
/** ふだんは止まらない要素（見出しや結果）へ、居場所を移す */
export function focusOn(el: HTMLElement | null | undefined) {
  if (el) { el.tabIndex = -1; el.focus({ preventScroll: true }) }
}

/** 結果が画面の外に出たとき、見える所まで送る。返した ref を結果の要素に付ける */
export function useReveal<T extends HTMLElement>(on: unknown) {
  const ref = useRef<T>(null)
  useEffect(() => {
    if (!on) return
    ref.current?.scrollIntoView({ block: 'start' })
    if (lostFocus()) focusOn(ref.current)
  }, [on])
  return ref
}

/** 経過時間（10 秒を超えることがある処理に添える） */
export function Elapsed() {
  const [n, setN] = useState(0)
  useEffect(() => { const t = window.setInterval(() => setN(x => x + 1), 1000); return () => window.clearInterval(t) }, [])
  return n > 2 ? <span className="sl-sub">（{n} 秒）</span> : null
}
