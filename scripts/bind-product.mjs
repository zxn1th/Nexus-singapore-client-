import { productStorage } from "../lib/production/config.mjs";
if (!process.env.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE || !productStorage(process.env, true)) {
  console.error("Set an explicit production product profile and use private, dedicated database and data directories. Existing bindings cannot be changed.");
  process.exitCode = 1;
} else {
  console.log("Storage bound to", process.env.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE);
}
