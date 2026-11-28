//! Pacto: acuerdos que se cobran solos.
//!
//! Un creador deposita tokens SPL (USDC) en un escrow con una condición escrita en
//! lenguaje natural sobre una página web pública. Un agente verificador (IA + Firecrawl)
//! revisa la página y, si la condición se cumple antes de la fecha límite, libera el pago.
//!
//! "La IA verifica, Solana paga": el agente NUNCA tiene el dinero. Solo puede mandar el
//! escrow al beneficiario fijado o regresarlo al creador. Pasada la fecha límite,
//! cualquiera puede regresar los fondos al creador.

use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token_interface::{
        self, CloseAccount, Mint, TokenAccount, TokenInterface, TransferChecked,
    },
};

declare_id!("11111111111111111111111111111111");

pub const PACT_SEED: &[u8] = b"pact";
pub const MAX_URL_LEN: usize = 200;
pub const MAX_CONDITION_LEN: usize = 280;

#[program]
pub mod pacto {
    use super::*;

    /// Crea el pacto y deposita `amount` tokens en el escrow (ATA de la PDA del pacto).
    pub fn create_pact(
        ctx: Context<CreatePact>,
        pact_id: u64,
        amount: u64,
        deadline: i64,
        url: String,
        condition: String,
    ) -> Result<()> {
        require!(amount > 0, PactoError::InvalidAmount);
        require!(!url.is_empty() && !condition.is_empty(), PactoError::EmptyField);
        require!(url.len() <= MAX_URL_LEN, PactoError::UrlTooLong);
        require!(condition.len() <= MAX_CONDITION_LEN, PactoError::ConditionTooLong);
        require_keys_neq!(
            ctx.accounts.beneficiary.key(),
            ctx.accounts.agent.key(),
            PactoError::AgentCannotBeBeneficiary
        );

        let now = Clock::get()?.unix_timestamp;
        require!(deadline > now, PactoError::DeadlineInPast);

        ctx.accounts.pact.set_inner(Pact {
            creator: ctx.accounts.creator.key(),
            beneficiary: ctx.accounts.beneficiary.key(),
            agent: ctx.accounts.agent.key(),
            mint: ctx.accounts.mint.key(),
            pact_id,
            amount,
            deadline,
            created_at: now,
            resolved_at: 0,
            status: PactStatus::Active,
            evidence_hash: [0u8; 32],
            bump: ctx.bumps.pact,
            url,
            condition,
        });

        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.creator_token.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.creator.to_account_info(),
                },
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;

        emit!(PactCreated {
            pact: ctx.accounts.pact.key(),
            creator: ctx.accounts.creator.key(),
            beneficiary: ctx.accounts.beneficiary.key(),
            amount,
            deadline,
        });
        Ok(())
    }

    /// Solo el agente. `met = true` paga al beneficiario (antes de la fecha límite);
    /// `met = false` regresa los fondos al creador (la condición ya no puede cumplirse).
    /// `evidence_hash` es el sha256 de la evidencia que el agente guardó off-chain.
    pub fn resolve(ctx: Context<Resolve>, met: bool, evidence_hash: [u8; 32]) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(
            ctx.accounts.pact.status == PactStatus::Active,
            PactoError::NotActive
        );
        if met {
            require!(now <= ctx.accounts.pact.deadline, PactoError::DeadlinePassed);
        }

        let destination = if met {
            &ctx.accounts.beneficiary_token
        } else {
            &ctx.accounts.creator_token
        };
        payout_and_close(
            &ctx.accounts.pact,
            &ctx.accounts.vault,
            &ctx.accounts.mint,
            destination,
            ctx.accounts.creator.to_account_info(),
            &ctx.accounts.token_program,
        )?;

        let pact = &mut ctx.accounts.pact;
        pact.status = if met {
            PactStatus::Released
        } else {
            PactStatus::Refunded
        };
        pact.evidence_hash = evidence_hash;
        pact.resolved_at = now;

        emit!(PactResolved {
            pact: pact.key(),
            met,
            evidence_hash,
        });
        Ok(())
    }

    /// Cualquiera puede llamarla pasada la fecha límite: regresa los fondos al creador.
    pub fn refund_expired(ctx: Context<RefundExpired>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(
            ctx.accounts.pact.status == PactStatus::Active,
            PactoError::NotActive
        );
        require!(now > ctx.accounts.pact.deadline, PactoError::DeadlineNotReached);

        payout_and_close(
            &ctx.accounts.pact,
            &ctx.accounts.vault,
            &ctx.accounts.mint,
            &ctx.accounts.creator_token,
            ctx.accounts.creator.to_account_info(),
            &ctx.accounts.token_program,
        )?;

        let pact = &mut ctx.accounts.pact;
        pact.status = PactStatus::Expired;
        pact.resolved_at = now;

        emit!(PactExpired { pact: pact.key() });
        Ok(())
    }

    /// Cancelación de mutuo acuerdo: firman creador y beneficiario; el dinero vuelve al creador.
    pub fn cancel(ctx: Context<Cancel>) -> Result<()> {
        require!(
            ctx.accounts.pact.status == PactStatus::Active,
            PactoError::NotActive
        );

        payout_and_close(
            &ctx.accounts.pact,
            &ctx.accounts.vault,
            &ctx.accounts.mint,
            &ctx.accounts.creator_token,
            ctx.accounts.creator.to_account_info(),
            &ctx.accounts.token_program,
        )?;

        let pact = &mut ctx.accounts.pact;
        pact.status = PactStatus::Cancelled;
        pact.resolved_at = Clock::get()?.unix_timestamp;

        emit!(PactCancelled { pact: pact.key() });
        Ok(())
    }
}

/// Transfiere todo el saldo del escrow a `to` (firmando con la PDA) y cierra el escrow,
/// regresando la renta al creador.
fn payout_and_close<'info>(
    pact: &Account<'info, Pact>,
    vault: &InterfaceAccount<'info, TokenAccount>,
    mint: &InterfaceAccount<'info, Mint>,
    to: &InterfaceAccount<'info, TokenAccount>,
    rent_destination: AccountInfo<'info>,
    token_program: &Interface<'info, TokenInterface>,
) -> Result<()> {
    let pact_id = pact.pact_id.to_le_bytes();
    let bump = [pact.bump];
    let seeds: &[&[u8]] = &[PACT_SEED, pact.creator.as_ref(), &pact_id, &bump];
    let signer = &[seeds];

    token_interface::transfer_checked(
        CpiContext::new_with_signer(
            token_program.to_account_info(),
            TransferChecked {
                from: vault.to_account_info(),
                mint: mint.to_account_info(),
                to: to.to_account_info(),
                authority: pact.to_account_info(),
            },
            signer,
        ),
        vault.amount,
        mint.decimals,
    )?;

    token_interface::close_account(CpiContext::new_with_signer(
        token_program.to_account_info(),
        CloseAccount {
            account: vault.to_account_info(),
            destination: rent_destination,
            authority: pact.to_account_info(),
        },
        signer,
    ))
}

// ---------------------------------------------------------------------------
// Cuentas
// ---------------------------------------------------------------------------

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum PactStatus {
    Active,
    Released,
    Refunded,
    Expired,
    Cancelled,
}

/// Los campos de tamaño fijo van primero para poder filtrar con memcmp
/// (agent en offset 8+64 = 72, status en offset 176).
#[account]
#[derive(InitSpace)]
pub struct Pact {
    pub creator: Pubkey,
    pub beneficiary: Pubkey,
    pub agent: Pubkey,
    pub mint: Pubkey,
    pub pact_id: u64,
    pub amount: u64,
    pub deadline: i64,
    pub created_at: i64,
    pub resolved_at: i64,
    pub status: PactStatus,
    pub evidence_hash: [u8; 32],
    pub bump: u8,
    #[max_len(MAX_URL_LEN)]
    pub url: String,
    #[max_len(MAX_CONDITION_LEN)]
    pub condition: String,
}

#[derive(Accounts)]
#[instruction(pact_id: u64)]
pub struct CreatePact<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    /// CHECK: solo se guarda su llave; recibe el pago si se cumple la condición.
    pub beneficiary: UncheckedAccount<'info>,

    /// CHECK: solo se guarda su llave; es quien verifica la condición.
    pub agent: UncheckedAccount<'info>,

    #[account(mint::token_program = token_program)]
    pub mint: InterfaceAccount<'info, Mint>,

    #[account(
        init,
        payer = creator,
        space = 8 + Pact::INIT_SPACE,
        seeds = [PACT_SEED, creator.key().as_ref(), &pact_id.to_le_bytes()],
        bump
    )]
    pub pact: Account<'info, Pact>,

    #[account(
        init,
        payer = creator,
        associated_token::mint = mint,
        associated_token::authority = pact,
        associated_token::token_program = token_program
    )]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = creator,
        associated_token::token_program = token_program
    )]
    pub creator_token: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Resolve<'info> {
    #[account(mut)]
    pub agent: Signer<'info>,

    #[account(
        mut,
        seeds = [PACT_SEED, pact.creator.as_ref(), &pact.pact_id.to_le_bytes()],
        bump = pact.bump,
        has_one = agent @ PactoError::NotAgent,
        has_one = creator,
        has_one = beneficiary,
        has_one = mint
    )]
    pub pact: Account<'info, Pact>,

    /// CHECK: validado con has_one; recibe la renta del escrow.
    #[account(mut)]
    pub creator: UncheckedAccount<'info>,

    /// CHECK: validado con has_one.
    pub beneficiary: UncheckedAccount<'info>,

    #[account(mint::token_program = token_program)]
    pub mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = pact,
        associated_token::token_program = token_program
    )]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init_if_needed,
        payer = agent,
        associated_token::mint = mint,
        associated_token::authority = beneficiary,
        associated_token::token_program = token_program
    )]
    pub beneficiary_token: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init_if_needed,
        payer = agent,
        associated_token::mint = mint,
        associated_token::authority = creator,
        associated_token::token_program = token_program
    )]
    pub creator_token: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RefundExpired<'info> {
    /// Cualquiera puede pagar la transacción.
    #[account(mut)]
    pub caller: Signer<'info>,

    #[account(
        mut,
        seeds = [PACT_SEED, pact.creator.as_ref(), &pact.pact_id.to_le_bytes()],
        bump = pact.bump,
        has_one = creator,
        has_one = mint
    )]
    pub pact: Account<'info, Pact>,

    /// CHECK: validado con has_one.
    #[account(mut)]
    pub creator: UncheckedAccount<'info>,

    #[account(mint::token_program = token_program)]
    pub mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = pact,
        associated_token::token_program = token_program
    )]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init_if_needed,
        payer = caller,
        associated_token::mint = mint,
        associated_token::authority = creator,
        associated_token::token_program = token_program
    )]
    pub creator_token: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Cancel<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    pub beneficiary: Signer<'info>,

    #[account(
        mut,
        seeds = [PACT_SEED, creator.key().as_ref(), &pact.pact_id.to_le_bytes()],
        bump = pact.bump,
        has_one = creator,
        has_one = beneficiary,
        has_one = mint
    )]
    pub pact: Account<'info, Pact>,

    #[account(mint::token_program = token_program)]
    pub mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = pact,
        associated_token::token_program = token_program
    )]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init_if_needed,
        payer = creator,
        associated_token::mint = mint,
        associated_token::authority = creator,
        associated_token::token_program = token_program
    )]
    pub creator_token: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

// ---------------------------------------------------------------------------
// Eventos y errores
// ---------------------------------------------------------------------------

#[event]
pub struct PactCreated {
    pub pact: Pubkey,
    pub creator: Pubkey,
    pub beneficiary: Pubkey,
    pub amount: u64,
    pub deadline: i64,
}

#[event]
pub struct PactResolved {
    pub pact: Pubkey,
    pub met: bool,
    pub evidence_hash: [u8; 32],
}

#[event]
pub struct PactExpired {
    pub pact: Pubkey,
}

#[event]
pub struct PactCancelled {
    pub pact: Pubkey,
}

#[error_code]
pub enum PactoError {
    #[msg("El monto debe ser mayor a cero")]
    InvalidAmount,
    #[msg("La URL y la condición no pueden estar vacías")]
    EmptyField,
    #[msg("La URL es demasiado larga (máx. 200 bytes)")]
    UrlTooLong,
    #[msg("La condición es demasiado larga (máx. 280 bytes)")]
    ConditionTooLong,
    #[msg("La fecha límite ya pasó")]
    DeadlineInPast,
    #[msg("El agente no puede ser el beneficiario")]
    AgentCannotBeBeneficiary,
    #[msg("Solo el agente verificador puede resolver el pacto")]
    NotAgent,
    #[msg("El pacto ya no está activo")]
    NotActive,
    #[msg("La fecha límite ya pasó; ya no se puede pagar al beneficiario")]
    DeadlinePassed,
    #[msg("La fecha límite todavía no llega")]
    DeadlineNotReached,
}
