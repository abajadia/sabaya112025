export async function uuidFrom(namespace: string, value: string | number) {
  const encoder = new TextEncoder()
  const input = encoder.encode(`${namespace}:${value}`)
  const hashBuffer = await crypto.subtle.digest("SHA-1", input)
  const hash = new Uint8Array(hashBuffer).slice(0, 16)
  hash[6] = (hash[6] & 0x0f) | 0x50
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
