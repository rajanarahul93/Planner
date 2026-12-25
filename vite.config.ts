import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'node', env: { TZ: 'America/New_York' }, // a DST zone, so local-day tests mean something
    // *.emu.test.ts talk to the Firebase emulator: only `npm run test:rules`, which starts it, runs them
    exclude: process.env.FIRESTORE_EMULATOR_HOST ? configDefaults.exclude : [...configDefaults.exclude, '**/*.emu.test.ts'],
  },
})
