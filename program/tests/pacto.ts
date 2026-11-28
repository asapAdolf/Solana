import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import {
  createMint,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  getAccount,
  mintTo,
} from "@solana/spl-token";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { createHash } from "crypto";
import { expect } from "chai";
import { Pacto } from "../target/types/pacto";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("pacto", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.Pacto as Program<Pacto>;
  const connection = provider.connection;
  const payer = (provider.wallet as anchor.Wallet).payer;

  const creator = payer;
  const beneficiary = Keypair.generate();
  const agent = Keypair.generate();
  const stranger = Keypair.generate();
  let mint: PublicKey;
  let creatorToken: PublicKey;
  let nextId = 1;

  const URL = "https://github.com/equipo/pacto/pull/3";
  const CONDITION = "El pull request #3 aparece como Merged";
  const evidenceHash = Array.from(createHash("sha256").update("evidencia").digest());

  const pactPda = (id: number) =>
    PublicKey.findProgramAddressSync(
      [Buffer.from("pact"), creator.publicKey.toBuffer(), new BN(id).toArrayLike(Buffer, "le", 8)],
      program.programId
    )[0];

  const balance = async (ata: PublicKey) => {
    try {
      return Number((await getAccount(connection, ata)).amount);
    } catch {
      return 0;
    }
  };

  async function createPact(amount: number, deadlineSecs: number) {
    const id = nextId++;
    const deadline = Math.floor(Date.now() / 1000) + deadlineSecs;
    await program.methods
      .createPact(new BN(id), new BN(amount), new BN(deadline), URL, CONDITION)
      .accounts({
        creator: creator.publicKey,
        beneficiary: beneficiary.publicKey,
        agent: agent.publicKey,
        mint,
      })
      .rpc();
    return { id, pact: pactPda(id) };
  }

  async function resolve(pact: PublicKey, met: boolean, signer = agent) {
    return program.methods
      .resolve(met, evidenceHash)
      .accountsPartial({
        agent: signer.publicKey,
        pact,
        creator: creator.publicKey,
        beneficiary: beneficiary.publicKey,
        mint,
      })
      .signers([signer])
      .rpc();
  }

  before(async () => {
    for (const kp of [agent, stranger, beneficiary]) {
      const sig = await connection.requestAirdrop(kp.publicKey, 2 * LAMPORTS_PER_SOL);
      await connection.confirmTransaction(sig, "confirmed");
    }
    mint = await createMint(connection, payer, payer.publicKey, null, 6);
    creatorToken = (
      await getOrCreateAssociatedTokenAccount(connection, payer, mint, creator.publicKey)
    ).address;
    await mintTo(connection, payer, mint, creatorToken, payer, 1_000_000_000);
  });

  it("crea un pacto y bloquea los fondos en el escrow", async () => {
    const before = await balance(creatorToken);
    const { pact } = await createPact(20_000_000, 3600);
    const acc = await program.account.pact.fetch(pact);
    expect(acc.amount.toNumber()).to.eq(20_000_000);
    expect(acc.condition).to.eq(CONDITION);
    expect(acc.status).to.deep.eq({ active: {} });
    const vault = getAssociatedTokenAddressSync(mint, pact, true);
    expect(await balance(vault)).to.eq(20_000_000);
    expect(await balance(creatorToken)).to.eq(before - 20_000_000);
  });

  it("el agente libera el pago al beneficiario cuando se cumple la condición", async () => {
    const { pact } = await createPact(5_000_000, 3600);
    const benAta = getAssociatedTokenAddressSync(mint, beneficiary.publicKey);
    const before = await balance(benAta);
    await resolve(pact, true);
    expect(await balance(benAta)).to.eq(before + 5_000_000);
    const acc = await program.account.pact.fetch(pact);
    expect(acc.status).to.deep.eq({ released: {} });
    expect(acc.evidenceHash).to.deep.eq(evidenceHash);
    // El escrow se cierra.
    expect(await connection.getAccountInfo(getAssociatedTokenAddressSync(mint, pact, true))).to.eq(null);
  });

  it("el agente puede regresar el dinero al creador (met = false)", async () => {
    const { pact } = await createPact(3_000_000, 3600);
    const before = await balance(creatorToken);
    await resolve(pact, false);
    expect(await balance(creatorToken)).to.eq(before + 3_000_000);
    expect((await program.account.pact.fetch(pact)).status).to.deep.eq({ refunded: {} });
  });

  it("nadie que no sea el agente puede resolver", async () => {
    const { pact } = await createPact(1_000_000, 3600);
    try {
      await resolve(pact, true, stranger);
      expect.fail("debió fallar");
    } catch (e: any) {
      expect(e.error?.errorCode?.code).to.eq("NotAgent");
    }
  });

  it("no se puede resolver dos veces", async () => {
    const { pact } = await createPact(1_000_000, 3600);
    await resolve(pact, true);
    try {
      await resolve(pact, true);
      expect.fail("debió fallar");
    } catch (e: any) {
      // El escrow ya está cerrado, así que falla al cargar cuentas o por NotActive.
      expect(String(e)).to.match(/NotActive|AccountNotInitialized|could not find account|3012/);
    }
  });

  it("no se puede reembolsar antes de la fecha límite", async () => {
    const { pact } = await createPact(1_000_000, 3600);
    try {
      await program.methods
        .refundExpired()
        .accountsPartial({ caller: stranger.publicKey, pact, creator: creator.publicKey, mint })
        .signers([stranger])
        .rpc();
      expect.fail("debió fallar");
    } catch (e: any) {
      expect(e.error?.errorCode?.code).to.eq("DeadlineNotReached");
    }
  });

  it("pasada la fecha límite: el agente ya no puede pagar y cualquiera reembolsa", async () => {
    const { pact } = await createPact(2_000_000, 2);
    await sleep(4000);
    try {
      await resolve(pact, true);
      expect.fail("debió fallar");
    } catch (e: any) {
      expect(e.error?.errorCode?.code).to.eq("DeadlinePassed");
    }
    const before = await balance(creatorToken);
    await program.methods
      .refundExpired()
      .accountsPartial({ caller: stranger.publicKey, pact, creator: creator.publicKey, mint })
      .signers([stranger])
      .rpc();
    expect(await balance(creatorToken)).to.eq(before + 2_000_000);
    expect((await program.account.pact.fetch(pact)).status).to.deep.eq({ expired: {} });
  });

  it("cancelar requiere la firma de creador y beneficiario", async () => {
    const { pact } = await createPact(1_000_000, 3600);
    const before = await balance(creatorToken);
    await program.methods
      .cancel()
      .accountsPartial({ creator: creator.publicKey, beneficiary: beneficiary.publicKey, pact, mint })
      .signers([beneficiary])
      .rpc();
    expect(await balance(creatorToken)).to.eq(before + 1_000_000);
    expect((await program.account.pact.fetch(pact)).status).to.deep.eq({ cancelled: {} });
  });

  it("rechaza fechas límite en el pasado y montos en cero", async () => {
    for (const [amount, secs, code] of [
      [1, -10, "DeadlineInPast"],
      [0, 3600, "InvalidAmount"],
    ] as const) {
      try {
        await createPact(amount, secs);
        expect.fail("debió fallar");
      } catch (e: any) {
        expect(e.error?.errorCode?.code).to.eq(code);
      }
    }
  });
});
