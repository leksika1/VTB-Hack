import pytest

from app.encryption import AesGcmFieldCipher, DataDecryptionError


def test_aes_gcm_roundtrip_and_ciphertext_does_not_expose_plaintext():
    cipher = AesGcmFieldCipher(b"a" * 32)
    encrypted = cipher.encrypt("4276000012345678")
    assert encrypted.startswith("v1:")
    assert "4276000012345678" not in encrypted
    assert cipher.decrypt(encrypted) == "4276000012345678"


def test_old_key_is_used_only_for_reading_and_wrong_key_has_clear_error():
    old = AesGcmFieldCipher(b"o" * 32)
    encrypted = old.encrypt("личный ID")
    rotated = AesGcmFieldCipher(b"n" * 32, [b"o" * 32])
    assert rotated.decrypt(encrypted) == "личный ID"
    with pytest.raises(DataDecryptionError, match="DATA_ENCRYPTION_KEY"):
        AesGcmFieldCipher(b"x" * 32).decrypt(encrypted)
