import app from './index.ts'
import { loadEnv } from './config/env.ts'
import { connectSupabase } from './lib/supabase.ts'

loadEnv()

const PORT = Number(process.env.PORT) || 4000

app.listen(PORT, async () => {
  console.log(`Backend: http://localhost:${PORT}`)
  await connectSupabase()
})
