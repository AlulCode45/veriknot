use aes_gcm::{
    aead::{Aead, KeyInit, OsRng},
    Aes256Gcm, Nonce,
};
use anyhow::{anyhow, Context, Result};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::PathBuf;

const KEY_FILE_NAME: &str = "master.key";

/// AES-256-GCM vault for encrypting environment secrets at rest.
#[derive(Clone)]
pub struct SecretVault {
    key: [u8; 32],
}

impl SecretVault {
    /// Load or generate a master key. Uses `VERIKNOT_MASTER_KEY` env var if set;
    /// otherwise uses an ephemeral key for `:memory:` or persists `~/.veriknot/master.key`.
    pub fn initialize(ephemeral: bool) -> Result<Self> {
        if let Ok(raw_key) = std::env::var("VERIKNOT_MASTER_KEY") {
            if !raw_key.trim().is_empty() {
                return Ok(Self::from_passphrase(&raw_key));
            }
        }

        if ephemeral {
            let mut key = [0u8; 32];
            aes_gcm::aead::rand_core::RngCore::fill_bytes(&mut OsRng, &mut key);
            return Ok(Self { key });
        }

        let key_path = default_key_path();
        if key_path.exists() {
            let content = std::fs::read_to_string(&key_path)
                .with_context(|| format!("Failed to read {}", key_path.display()))?;
            return Ok(Self::from_passphrase(content.trim()));
        }

        if let Some(parent) = key_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut random_bytes = [0u8; 32];
        aes_gcm::aead::rand_core::RngCore::fill_bytes(&mut OsRng, &mut random_bytes);
        let encoded = B64.encode(random_bytes);
        std::fs::write(&key_path, &encoded)?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&key_path, std::fs::Permissions::from_mode(0o600));
        }

        Ok(Self::from_passphrase(&encoded))
    }

    pub fn from_passphrase(passphrase: &str) -> Self {
        let mut hasher = Sha256::new();
        hasher.update(passphrase.as_bytes());
        let digest = hasher.finalize();
        let mut key = [0u8; 32];
        key.copy_from_slice(&digest);
        Self { key }
    }

    /// Encrypt a secret key-value map into `v1:<b64_nonce>:<b64_ciphertext>`.
    pub fn encrypt_map(&self, secrets: &HashMap<String, String>) -> Result<String> {
        if secrets.is_empty() {
            return Ok(String::new());
        }
        let plaintext = serde_json::to_vec(secrets)?;
        let cipher = Aes256Gcm::new_from_slice(&self.key)
            .map_err(|e| anyhow!("Invalid AES-256 key: {e}"))?;

        let mut nonce_bytes = [0u8; 12];
        aes_gcm::aead::rand_core::RngCore::fill_bytes(&mut OsRng, &mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);

        let ciphertext = cipher
            .encrypt(nonce, plaintext.as_ref())
            .map_err(|e| anyhow!("Encryption failed: {e}"))?;

        Ok(format!(
            "v1:{}:{}",
            B64.encode(nonce_bytes),
            B64.encode(ciphertext)
        ))
    }

    /// Decrypt `v1:<b64_nonce>:<b64_ciphertext>` back into a secret key-value map.
    pub fn decrypt_map(&self, blob: &str) -> Result<HashMap<String, String>> {
        if blob.trim().is_empty() {
            return Ok(HashMap::new());
        }
        let parts: Vec<&str> = blob.splitn(3, ':').collect();
        if parts.len() != 3 || parts[0] != "v1" {
            return Err(anyhow!("Unsupported encrypted secret blob format"));
        }
        let nonce_bytes = B64.decode(parts[1])?;
        let ciphertext = B64.decode(parts[2])?;
        if nonce_bytes.len() != 12 {
            return Err(anyhow!("Invalid AES-GCM nonce length"));
        }

        let cipher = Aes256Gcm::new_from_slice(&self.key)
            .map_err(|e| anyhow!("Invalid AES-256 key: {e}"))?;
        let plaintext = cipher
            .decrypt(Nonce::from_slice(&nonce_bytes), ciphertext.as_ref())
            .map_err(|_| anyhow!("Secret decryption failed (invalid master key or tampered data)"))?;

        let map: HashMap<String, String> = serde_json::from_slice(&plaintext)?;
        Ok(map)
    }
}

fn default_key_path() -> PathBuf {
    let home = std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .unwrap_or_else(|_| ".".to_string());
    PathBuf::from(home).join(".veriknot").join(KEY_FILE_NAME)
}
