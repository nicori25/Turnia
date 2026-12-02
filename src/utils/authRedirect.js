export function authRedirect(origin, basePath = '/', recovery = false) {
  const url = new URL(basePath, origin)
  if (recovery) url.searchParams.set('auth', 'recovery')
  return url.href
}
