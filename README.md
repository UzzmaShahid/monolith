# Monolith

A construction management system. **Pay only for what arrived.**

## Problem Statement

Many small construction companies manage their work with registers and WhatsApp. A supplier may bill for 1,000 bricks when only 940 arrived, and nobody notices. The owner also does not know how much money is left for each site, and records can be changed later without proof.

Monolith compares three numbers from three different people: what the owner **ordered**, what the site engineer **counted**, and what the supplier **billed**. If they do not match, the payment is put on hold until the owner decides.

## Architecture

```mermaid
flowchart LR
  A["Client<br/>Next.js, React, TypeScript<br/>Redux Toolkit and Thunk"] <-->|"REST API (JSON)"| B["Server<br/>Node.js, Express<br/>JWT, Zod"]
  B -.->|"Live updates (Socket.IO)"| A
  B <-->|Mongoose| C[("MongoDB Atlas<br/>GridFS for photos")]
```

| Part | Folder | Work |
|---|---|---|
| Client | `web` | Shows the pages and calls the API |
| Server | `server` | Checks the login, role and input, applies the rules and answers with JSON |
| Database | MongoDB Atlas | Keeps the records, photos and files |

The API is described in [docs/API.md](docs/API.md). It can be tested with the Postman file in the same folder.