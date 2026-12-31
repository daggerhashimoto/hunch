#![cfg(test)]

use super::*;
use p256::ecdsa::{signature::hazmat::PrehashSigner, Signature as P256Sig, SigningKey};
use sha2::{Digest, Sha256};
use soroban_sdk::{auth::Context, crypto::Hash, Bytes, BytesN, Env, Vec};

fn make_real_webauthn_sig(
    env: &Env,
    signing_key: &SigningKey,
    payload: &[u8; 32],
    flags: u8,
    override_challenge: Option<&str>,
) -> WebAuthnSignature {
    let challenge_bytes = base64url_encode_32(payload);
    let challenge_str = override_challenge
        .unwrap_or_else(|| core::str::from_utf8(&challenge_bytes).unwrap());

    let mut json_buf = [0u8; 160];
    let prefix = b"{\"type\":\"webauthn.get\",\"challenge\":\"";
    let suffix = b"\",\"origin\":\"https://safebet.app\"}";
    let mut len = 0usize;
    json_buf[len..len + prefix.len()].copy_from_slice(prefix);
    len += prefix.len();
    json_buf[len..len + challenge_str.len()].copy_from_slice(challenge_str.as_bytes());
    len += challenge_str.len();
    json_buf[len..len + suffix.len()].copy_from_slice(suffix);
    len += suffix.len();

    let client_data_slice = &json_buf[..len];

    // Standard 37-byte WebAuthn authenticatorData: 32B rpIdHash || 1B flags || 4B signCount
    let mut auth_data = [0u8; 37];
    auth_data[32] = flags;

    // SHA256(authenticatorData || SHA256(clientDataJSON))
    let cd_hash: [u8; 32] = Sha256::digest(client_data_slice).into();
    let mut msg = [0u8; 69];
    msg[..37].copy_from_slice(&auth_data);
    msg[37..69].copy_from_slice(&cd_hash);
    let digest: [u8; 32] = Sha256::digest(&msg).into();

    let sig: P256Sig = signing_key.sign_prehash(&digest).unwrap();
    let normalized = sig.normalize_s().unwrap_or(sig);
    let raw_sig: [u8; 64] = normalized.to_bytes().into();

    WebAuthnSignature {
        authenticator_data: Bytes::from_slice(env, &auth_data),
        client_data_json: Bytes::from_slice(env, client_data_slice),
        signature: BytesN::from_array(env, &raw_sig),
    }
}

#[test]
fn test_real_webauthn_secp256r1_check_auth() {
    let env = Env::default();

    // Deterministic P-256 keypair for reproducible test
    let sk_bytes = [7u8; 32];
    let signing_key = SigningKey::from_bytes((&sk_bytes).into()).unwrap();
    let vk = signing_key.verifying_key();
    let encoded_pt = vk.to_encoded_point(false); // 65 bytes uncompressed (0x04 || X || Y)
    let pub_arr: [u8; 65] = encoded_pt.as_bytes().try_into().unwrap();

    let contract_id = env.register(
        SafeBetPasskey,
        (
            BytesN::from_array(&env, &pub_arr),
            Bytes::from_slice(&env, b"cred-123"),
        ),
    );

    let payload_hash: Hash<32> = env
        .crypto()
        .sha256(&Bytes::from_slice(&env, b"safebet-tx-auth-payload"));
    let payload = payload_hash.to_array();
    let valid_sig = make_real_webauthn_sig(&env, &signing_key, &payload, 0x05, None);

    // Invoke __check_auth directly through Soroban test host
    env.as_contract(&contract_id, || {
        let res = SafeBetPasskey::__check_auth(
            env.clone(),
            payload_hash.clone(),
            valid_sig,
            Vec::<Context>::new(&env),
        );
        assert_eq!(res, Ok(()));

        // Reject missing User-Present flag (flags = 0x00)
        let bad_up = make_real_webauthn_sig(&env, &signing_key, &payload, 0x00, None);
        let err_up = SafeBetPasskey::__check_auth(
            env.clone(),
            payload_hash.clone(),
            bad_up,
            Vec::<Context>::new(&env),
        );
        assert_eq!(err_up, Err(PasskeyError::UserNotPresent));

        // Reject mismatched challenge
        let bad_ch = make_real_webauthn_sig(
            &env,
            &signing_key,
            &payload,
            0x05,
            Some("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
        );
        let err_ch = SafeBetPasskey::__check_auth(
            env.clone(),
            payload_hash,
            bad_ch,
            Vec::<Context>::new(&env),
        );
        assert_eq!(err_ch, Err(PasskeyError::ChallengeMismatch));
    });
}
