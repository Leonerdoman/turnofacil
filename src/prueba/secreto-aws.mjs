// Lee un secreto de Secrets Manager por ARN. El SDK viene en el runtime de Lambda; se importa
// solo aquí, en tiempo de ejecución, para que las pruebas corran sin tenerlo instalado.
let cliente;

export async function leerSecretoAws(arn) {
  if (!cliente) {
    const { SecretsManagerClient } = await import('@aws-sdk/client-secrets-manager');
    cliente = new SecretsManagerClient({});
  }
  const { GetSecretValueCommand } = await import('@aws-sdk/client-secrets-manager');
  const r = await cliente.send(new GetSecretValueCommand({ SecretId: arn }));
  return r.SecretString;
}
