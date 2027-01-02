async function start() {
  if (import.meta.env.MODE === 'review') await (await import('./web')).restored
  await import('./app')
}
void start().catch((e) => {
  console.error(e)
  document.body.textContent = String(e)
})
