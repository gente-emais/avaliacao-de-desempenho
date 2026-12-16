// Ícones de traço usados na entrada: etapas da avaliação de desempenho e valores do jeito Emais de ser.
import type { ReactNode } from 'react'

const Svg = ({ children }: { children: ReactNode }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)

export const ICONES = {
  // Avaliação de desempenho
  contratacao: <Svg><path d="M9 4h6v3H9z" /><path d="M7 5H5v16h14V5h-2" /><path d="m8.5 13 2.5 2.5 4.5-5" /></Svg>,
  avaliacao: <Svg><path d="M4 20V10" /><path d="M10 20V5" /><path d="M16 20v-8" /><path d="M21 20H3" /><path d="m4 6 6-3 6 5 5-3" /></Svg>,
  feedback: <Svg><path d="M4 5h16v10H9l-5 4z" /><path d="M8 9h8M8 12h5" /></Svg>,
  pdi: <Svg><path d="M4 20h4v-4h4v-4h4V8h4" /><path d="m16 4 4 4" /><path d="M20 4v4h-4" /></Svg>,
  // Jeito Emais de ser
  cliente: <Svg><path d="M3 11 12 4l9 7" /><path d="M5 10v10h14V10" /><path d="M12 17.5s-3-1.8-3-3.8a1.6 1.6 0 0 1 3-.8 1.6 1.6 0 0 1 3 .8c0 2-3 3.8-3 3.8z" /></Svg>,
  resultado: <Svg><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="0.5" /><path d="M12 2v3M22 12h-3" /></Svg>,
  time: <Svg><circle cx="8" cy="8" r="3" /><circle cx="16" cy="8" r="3" /><path d="M2.5 20c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5" /><path d="M14 14.6c.6-.1 1.3-.1 2-.1 3 0 5.5 2.5 5.5 5.5" /></Svg>,
  meritocracia: <Svg><path d="M8 4h8v5a4 4 0 0 1-8 0z" /><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4" /><path d="M12 13v4M8 20h8M10 17h4v3h-4z" /></Svg>,
  dono: <Svg><circle cx="8" cy="15" r="4" /><path d="m11 12 8-8" /><path d="m16 7 2 2M18 5l2 2" /></Svg>,
}
