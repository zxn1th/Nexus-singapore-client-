async function main() {
  console.log("Checking if http://localhost:3000 is alive...");
  try {
    const res = await fetch("http://127.0.0.1:3000/api/health");
    console.log("Health check status:", res.status);
    const body = await res.text();
    console.log("Health check body:", body);
  } catch (e) {
    console.log("Health check failed:", e.message);
    // Try root
    try {
      const res2 = await fetch("http://127.0.0.1:3000/");
      console.log("Root status:", res2.status);
    } catch (e2) {
      console.log("Root check failed:", e2.message);
    }
  }
}

main().catch(console.error);
