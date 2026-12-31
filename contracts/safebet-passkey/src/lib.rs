#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum PasskeyError {
    MissingSigner = 1,
    InvalidAuthenticatorData = 2,
    UserNotPresent = 3,
    InvalidClientDataType = 4,
    ChallengeMismatch = 5,
    InvalidPublicKey = 6,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WebAuthnSignature {
    /// Raw WebAuthn authenticatorData bytes (>= 37 bytes).
    pub authenticator_data: Bytes,
    /// Raw UTF-8 JSON bytes of clientDataJSON returned by browser WebAuthn.
    pub client_data_json: Bytes,
    /// Low-S normalized 64-byte secp256r1 (r || s) signature.
    pub signature: BytesN<64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SignerInfo {
    /// 65-byte uncompressed SEC1 secp256r1 public key (0x04 || X || Y).
    pub public_key: BytesN<65>,
    /// WebAuthn credential ID bytes for client lookup.
    pub credential_id: Bytes,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Signer,
}

#[contract]
pub struct SafeBetPasskey;

#[contractimpl]
impl SafeBetPasskey {
    pub fn __constructor(
        env: Env,
        public_key: BytesN<65>,
        credential_id: Bytes,
    ) -> Result<(), PasskeyError> {
        if public_key.get(0) != Some(0x04) {
            return Err(PasskeyError::InvalidPublicKey);
        }
        let info = SignerInfo {
            public_key,
            credential_id,
        };
        env.storage().instance().set(&DataKey::Signer, &info);
        Ok(())
    }

    pub fn get_signer(env: Env) -> Result<SignerInfo, PasskeyError> {
        env.storage()
            .instance()
            .get(&DataKey::Signer)
            .ok_or(PasskeyError::MissingSigner)
    }

    /// Rotate passkey signer (authorized by the existing passkey via __check_auth).
    pub fn rotate_signer(
        env: Env,
        new_public_key: BytesN<65>,
        new_credential_id: Bytes,
    ) -> Result<(), PasskeyError> {
        env.current_contract_address().require_auth();
        if new_public_key.get(0) != Some(0x04) {
            return Err(PasskeyError::InvalidPublicKey);
        }
        let info = SignerInfo {
            public_key: new_public_key,
            credential_id: new_credential_id,
        };
        env.storage().instance().set(&DataKey::Signer, &info);
        Ok(())
    }
}

#[contractimpl]
impl CustomAccountInterface for SafeBetPasskey {
    type Signature = WebAuthnSignature;
    type Error = PasskeyError;

    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: WebAuthnSignature,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), PasskeyError> {
        let signer: SignerInfo = env
            .storage()
            .instance()
            .get(&DataKey::Signer)
            .ok_or(PasskeyError::MissingSigner)?;

        // 1. Validate authenticatorData length & User-Present (UP) flag (bit 0 of byte 32).
        if signature.authenticator_data.len() < 37 {
            return Err(PasskeyError::InvalidAuthenticatorData);
        }
        let flags = signature.authenticator_data.get(32).unwrap_or(0);
        if (flags & 0x01) == 0 {
            return Err(PasskeyError::UserNotPresent);
        }

        // 2. Verify clientDataJSON contains `"type":"webauthn.get"` and base64url(signature_payload).
        let expected_type = b"\"type\":\"webauthn.get\"";
        if !bytes_contains(&signature.client_data_json, expected_type) {
            return Err(PasskeyError::InvalidClientDataType);
        }

        let raw_payload: [u8; 32] = signature_payload.to_array();
        let challenge_b64 = base64url_encode_32(&raw_payload);
        let mut challenge_needle = [0u8; 13 + 43 + 1];
        challenge_needle[..13].copy_from_slice(b"\"challenge\":\"");
        challenge_needle[13..56].copy_from_slice(&challenge_b64);
        challenge_needle[56] = b'"';
        if !bytes_contains(&signature.client_data_json, &challenge_needle) {
            return Err(PasskeyError::ChallengeMismatch);
        }

        // 3. WebAuthn message digest: SHA256(authenticatorData || SHA256(clientDataJSON)).
        let client_data_hash = env.crypto().sha256(&signature.client_data_json);
        let mut signed_msg = Bytes::new(&env);
        signed_msg.append(&signature.authenticator_data);
        signed_msg.extend_from_array(&client_data_hash.to_array());
        let final_digest = env.crypto().sha256(&signed_msg);

        // 4. Native Soroban secp256r1 verification (traps if signature is invalid).
        env.crypto()
            .secp256r1_verify(&signer.public_key, &final_digest, &signature.signature);

        Ok(())
    }
}

fn bytes_contains(haystack: &Bytes, needle: &[u8]) -> bool {
    let h_len = haystack.len() as usize;
    let n_len = needle.len();
    if n_len == 0 || h_len < n_len {
        return false;
    }
    let limit = h_len - n_len;
    for i in 0..=limit {
        let mut matched = true;
        for (j, &b) in needle.iter().enumerate() {
            if haystack.get((i + j) as u32) != Some(b) {
                matched = false;
                break;
            }
        }
        if matched {
            return true;
        }
    }
    false
}

/// Pure `no_std` RFC 4648 base64url (no padding) encoder for a 32-byte hash -> 43 ASCII bytes.
fn base64url_encode_32(input: &[u8; 32]) -> [u8; 43] {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = [0u8; 43];
    let mut o = 0usize;
    let mut i = 0usize;
    while i < 30 {
        let b0 = input[i];
        let b1 = input[i + 1];
        let b2 = input[i + 2];
        out[o] = TABLE[(b0 >> 2) as usize];
        out[o + 1] = TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize];
        out[o + 2] = TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize];
        out[o + 3] = TABLE[(b2 & 0x3f) as usize];
        i += 3;
        o += 4;
    }
    // Final 2 bytes (indices 30, 31) -> 3 base64url chars (indices 40, 41, 42)
    let b0 = input[30];
    let b1 = input[31];
    out[40] = TABLE[(b0 >> 2) as usize];
    out[41] = TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize];
    out[42] = TABLE[((b1 & 0x0f) << 2) as usize];
    out
}

#[cfg(test)]
mod test;
