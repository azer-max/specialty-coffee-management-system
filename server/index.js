import app from './app.js'

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is required. Copy .env.example to .env and set one.')
  process.exit(1)
}

const port = Number(process.env.PORT || 4000)
app.listen(port, () => {
  console.log(`API listening on ${port}`)
})
