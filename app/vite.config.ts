import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Publicado na Vercel em https://avd-emais.vercel.app (projeto avd-emais)
export default defineConfig({ plugins: [react()], base: process.env.VITE_BASE ?? '/' })
