import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import { MISURA_DIRETTA, misura, RaccoltaStrumenti, SPAZIO_ESTESI, type Collegabile } from "./raccolta-strumenti.ts";

const breve = tool("saluta", "Saluta qualcuno.", { chi: z.string() }, async ({ chi }) => ({ content: [{ type: "text", text: `Ciao ${chi}` }] }));
const lungo = tool("propone", `Propone una cosa lunga. ${"Dettagli. ".repeat(300)}`, { cosa: z.string() }, async ({ cosa }) => ({ content: [{ type: "text", text: `Proposto ${cosa}` }] }));

async function collegati(server: Collegabile | undefined): Promise<Client> {
  assert.ok(server !== undefined);
  const [lato, latoServer] = InMemoryTransport.createLinkedPair();
  await server.connect(latoServer);
  const client = new Client({ name: "motore", version: "1" });
  await client.connect(lato);
  return client;
}

test("gli strumenti troppo lunghi non si dichiarano: si raggiungono con «estesi», e l'indice li elenca (ADR 0076)", async (t) => {
  assert.ok(misura({ description: lungo.description, inputSchema: { type: "object" } }) > MISURA_DIRETTA);
  const nonPartiti: string[] = [];
  const raccolta = await RaccoltaStrumenti.apri(
    {
      shinka: createSdkMcpServer({ name: "shinka", version: "1", tools: [breve, lungo] }),
      rotto: { type: "stdio", command: "/non/esiste/server-mcp" },
    },
    { cwd: tmpdir(), alNonPartito: (nome) => nonPartiti.push(nome) },
  );
  t.after(() => raccolta.chiudi());
  assert.deepEqual(nonPartiti, ["rotto"]);
  assert.deepEqual(raccolta.spazi(), ["shinka", SPAZIO_ESTESI]);
  assert.match(raccolta.indice() ?? "", /- shinka\.propone: Propone una cosa lunga\./);

  // Lo spazio di Shinka dichiara solo quello breve, e lo chiama.
  const shinka = await collegati(raccolta.serverPer("shinka"));
  assert.deepEqual((await shinka.listTools()).tools.map((uno) => uno.name), ["saluta"]);
  assert.deepEqual((await shinka.callTool({ name: "saluta", arguments: { chi: "Ada" } })).content, [{ type: "text", text: "Ciao Ada" }]);

  // «estesi» ne dice lo schema e lo chiama.
  const estesi = await collegati(raccolta.serverPer(SPAZIO_ESTESI));
  assert.deepEqual((await estesi.listTools()).tools.map((uno) => uno.name), ["descrivi_strumento", "usa_strumento"]);
  const descritto = (await estesi.callTool({ name: "descrivi_strumento", arguments: { server: "shinka", nome: "propone" } })).content as { text: string }[];
  assert.match(descritto[0]?.text ?? "", /Propone una cosa lunga[\s\S]*"cosa"/);
  const usato = await estesi.callTool({ name: "usa_strumento", arguments: { server: "shinka", nome: "propone", argomenti: { cosa: "un tema" } } });
  assert.deepEqual(usato.content, [{ type: "text", text: "Proposto un tema" }]);
  const sbagliato = await estesi.callTool({ name: "usa_strumento", arguments: { server: "shinka", nome: "non-esiste", argomenti: {} } });
  assert.equal(sbagliato.isError, true);
  assert.equal(raccolta.serverPer("rotto"), undefined);
});

test("senza strumenti troppo lunghi non c'è lo spazio «estesi» né l'indice", async (t) => {
  const raccolta = await RaccoltaStrumenti.apri({ shinka: createSdkMcpServer({ name: "shinka", version: "1", tools: [breve] }) }, { cwd: tmpdir() });
  t.after(() => raccolta.chiudi());
  assert.deepEqual(raccolta.spazi(), ["shinka"]);
  assert.equal(raccolta.indice(), undefined);
  assert.equal(raccolta.serverPer(SPAZIO_ESTESI), undefined);
});
