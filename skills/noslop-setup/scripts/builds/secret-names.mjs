const SECRET_NAME =
  /^(\.env(rc|\..+)?|.+\.(env|pem|key|p12|pfx|kdbx|keystore|jks|tfvars|tfstate)|id_(rsa|dsa|ecdsa|ed25519)|\.(ssh|aws|gnupg|kube|docker|azure|npmrc|netrc|pypirc|pgpass|git-credentials|claude\.json|credentials.*)|_netrc|auth\.json|hosts\.yml|(credentials?|secrets?)(\.(json|ya?ml|toml|ini|txt))?)$/i;
const EXAMPLE = /^\.env\.(example|sample|template|dist)$/i;

export const isSecret = (file) => file.split('/').some((name) => SECRET_NAME.test(name) && !EXAMPLE.test(name));
