# COLDTRACE

Industrial cold-storage monitoring and incident-memory dashboard built with persistent agent memory via **Hindsight**.

## Hindsight Memory Integration
- **Bank ID:** `coldtrace`
- **Operations:**
  - `RETAIN`: Stores cold-storage incidents, root causes, and maintenance interventions
  - `RECALL`: Retrieves similar past incidents and tags
  - `REFLECT`: Synthesizes whether past interventions worked across retained history
- **Runtime:** Self-hosted Hindsight (`ghcr.io/vectorize-io/hindsight:latest`) backed by Ollama (`llama3.2:3b`) with persistent Docker volume `hindsight-data` mounted at `/home/hindsight/.pg0`
- **Edge / Tunnel Config:** `HINDSIGHT_BASE_URL` points to the active HTTPS tunnel exposing port `8888`

## Local Setup
1. Run Ollama locally and pull `llama3.2:3b`:
   `ollama pull llama3.2:3b`

2. Start Hindsight with persistent storage:
   `docker run -d --name hindsight -p 8888:8888 -v hindsight-data:/home/hindsight/.pg0 -e HINDSIGHT_API_LLM_PROVIDER=ollama -e HINDSIGHT_API_LLM_MODEL=llama3.2:3b -e HINDSIGHT_API_LLM_BASE_URL=http://host.docker.internal:11434/v1 ghcr.io/vectorize-io/hindsight:latest`

3. Expose port `8888` over HTTPS:
   `cloudflared tunnel --url http://localhost:8888`

4. Set these secrets in Supabase / Bolt:
   - `HINDSIGHT_BASE_URL` = your active `https://….trycloudflare.com` URL (no trailing slash)
   - `HINDSIGHT_BANK_ID` = `coldtrace`
