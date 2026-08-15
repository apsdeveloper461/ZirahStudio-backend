import app from './index.js'
import { loadEnv } from './config/env.js'
import { connectSupabase } from './lib/supabase.js'

loadEnv()

const PORT = Number(process.env.PORT) || 4000

app.listen(PORT, async () => {
  console.log(`Backend: http://localhost:${PORT}`)
  await connectSupabase()
})
