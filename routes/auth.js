import express from 'express';
import crypto from 'crypto';
import { myConfig } from '../config.js';
import {
  CognitoIdentityProviderClient,
  SignUpCommand,
  ConfirmSignUpCommand,
  InitiateAuthCommand
} from '@aws-sdk/client-cognito-identity-provider';

const authRouter = express.Router();
const cognitoClient = new CognitoIdentityProviderClient({ region: myConfig.region });

function generateSecretHash(usernameOrEmail) {
  const hmac = crypto.createHmac('sha256', myConfig.clientSecret);
  hmac.update(usernameOrEmail + myConfig.clientId);
  return hmac.digest('base64');
}

 // POST /auth/signup
 // { username, password, email }
 
authRouter.post('/signup', async (req, res, next) => {
  try {
    const { username, password, email } = req.body || {};
    if (!username || !password || !email) {
      return res.status(400).json({ error: 'username, password, email required' });
    }

    const signUpCmd = new SignUpCommand({
      ClientId: myConfig.clientId,
      SecretHash: generateSecretHash(username),
      Username: username,
      Password: password,
      UserAttributes: [
        { Name: 'email', Value: email }
      ]
    });

    const result = await cognitoClient.send(signUpCmd);
    res.json({ userConfirmed: result.UserConfirmed ?? false, codeDelivery: result.CodeDeliveryDetails });
  } catch (error) {
    next(error);
  }
});

 // POST /auth/confirm
 // { username, code }
 
authRouter.post('/confirm', async (req, res, next) => {
  try {
    const { username, code } = req.body || {};
    if (!username || !code) return res.status(400).json({ error: 'username and code required' });

    const confirmCmd = new ConfirmSignUpCommand({
      ClientId: myConfig.clientId,
      SecretHash: generateSecretHash(username),
      Username: username,
      ConfirmationCode: code
    });

    await cognitoClient.send(confirmCmd);
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

 //POST /auth/login
 //{ username, password }
 //Returns IdToken to be used as Bearer token
 
authRouter.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'username and password required' });

    const authCmd = new InitiateAuthCommand({
      ClientId: myConfig.clientId,
      AuthFlow: 'USER_PASSWORD_AUTH',
      AuthParameters: {
        USERNAME: username,
        PASSWORD: password,
        SECRET_HASH: generateSecretHash(username)
      }
    });

    const authResult = await cognitoClient.send(authCmd);
    const idToken = authResult.AuthenticationResult?.IdToken;
    const accessToken = authResult.AuthenticationResult?.AccessToken;
    const refreshToken = authResult.AuthenticationResult?.RefreshToken;

    if (!idToken) return res.status(401).json({ error: 'Login failed' });
    res.json({ idToken, accessToken, refreshToken });
  } catch (error) {
    next(error);
  }
});

export default authRouter;