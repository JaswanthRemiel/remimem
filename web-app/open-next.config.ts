import { defineCloudflareConfig } from '@opennextjs/cloudflare';

// shortcut: no incremental cache (R2/KV), so revalidated pages refresh only on redeploy; add R2 cache if content becomes dynamic.
export default defineCloudflareConfig({});
