import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { myConfig } from '../config.js';

const jwtVerifier = CognitoJwtVerifier.create({
  userPoolId: myConfig.userPoolId,
  tokenUse: 'id',
  clientId: myConfig.clientId
});

export async function checkAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const tokenValue = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!tokenValue) return res.status(401).json({ error: 'Missing Bearer token' });

    const tokenPayload = await jwtVerifier.verify(tokenValue);
    req.userData = {
      sub: tokenPayload.sub,
      email: tokenPayload.email || tokenPayload['cognito:username'],
      username: tokenPayload['cognito:username'] || tokenPayload.email
    };
    next();
  } catch (error) {
    console.error('JWT verification failed:', error);
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}