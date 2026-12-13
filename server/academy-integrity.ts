/** The archive format hashes JSON values (including string escaping). Native
 * SHA-256 verifies that same format without hashing megabytes on the JS thread. */
export async function academyIntegrityHash(value:unknown):Promise<string>{
 const encoded=new TextEncoder().encode(JSON.stringify(value))
 const digest=await crypto.subtle.digest('SHA-256',encoded)
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')
}
