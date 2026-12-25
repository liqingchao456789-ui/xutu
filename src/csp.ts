// Configure Zod before the MCP SDK constructs its schemas. Strict desktop
// pages cannot run the default JIT capability probe (new Function).
import { config } from 'zod/v4/core'
config({ jitless: true })
