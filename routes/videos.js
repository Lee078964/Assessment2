import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import { checkAuth } from '../middleware/auth.js';
import { myConfig } from '../config.js';

import { S3Client, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand, QueryCommand, GetCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';

const videoRouter = express.Router();

const s3Client = new S3Client({ region: myConfig.region });
const ddbClient = new DynamoDBClient({ region: myConfig.region });
const docClient = DynamoDBDocumentClient.from(ddbClient);

// Helpers
function getPartitionKey(email) { return email; }
function getSortKey(videoId) { return `video#${videoId}`; }

 // POST /videos
 // Body: { filename, contentType }
 // Returns: { videoId, putUrl, getUrl (hint) }
 
videoRouter.post('/', checkAuth, async (req, res, next) => {
  try {
    const { filename, contentType } = req.body || {};
    if (!filename || !contentType) {
      return res.status(400).json({ error: 'filename and contentType required' });
    }

    const newVideoId = uuidv4();
    const s3Key = `${req.userData.username}/${newVideoId}/${filename}`;

    // 1) Create metadata row in DynamoDB
    await docClient.send(new PutCommand({
      TableName: myConfig.ddbTable,
      Item: {
        'qut-username': getPartitionKey(req.userData.email),
        sortKey: getSortKey(newVideoId),
        videoId: newVideoId,
        key: s3Key,
        filename: filename,
        contentType: contentType,
        createdAt: new Date().toISOString()
      }
    }));

    // 2) Pre-signed PUT for client upload
    const putCommand = new PutObjectCommand({
      Bucket: myConfig.s3Bucket,
      Key: s3Key,
      ContentType: contentType
    });
    const putSignedUrl = await getSignedUrl(s3Client, putCommand, { expiresIn: 3600 });

    // Hint for fetching later
    const getCommand = new GetObjectCommand({ Bucket: myConfig.s3Bucket, Key: s3Key });
    const getSignedUrlValue = await getSignedUrl(s3Client, getCommand, { expiresIn: 3600 });

    res.json({ videoId: newVideoId, putUrl: putSignedUrl, getUrl: getSignedUrlValue });
  } catch (error) {
    next(error);
  }
});

 // GET /videos
 // Lists current user's videos
 
videoRouter.get('/', checkAuth, async (req, res, next) => {
  try {
    const queryResult = await docClient.send(new QueryCommand({
      TableName: myConfig.ddbTable,
      KeyConditionExpression: '#pk = :val',
      ExpressionAttributeNames: { '#pk': 'qut-username' },
      ExpressionAttributeValues: { ':val': getPartitionKey(req.userData.email) }
    }));

    res.json({ items: queryResult.Items ?? [] });
  } catch (error) {
    next(error);
  }
});

 // GET /videos/:id/url
 // Returns pre-signed GET URL for a video
 
videoRouter.get('/:id/url', checkAuth, async (req, res, next) => {
  try {
    const videoId = req.params.id;
    const itemResponse = await docClient.send(new GetCommand({
      TableName: myConfig.ddbTable,
      Key: { 'qut-username': getPartitionKey(req.userData.email), sortKey: getSortKey(videoId) }
    }));
    const videoItem = itemResponse.Item;
    if (!videoItem) return res.status(404).json({ error: 'Video not found' });

    const getCmd = new GetObjectCommand({ Bucket: myConfig.s3Bucket, Key: videoItem.key });
    const signedUrl = await getSignedUrl(s3Client, getCmd, { expiresIn: 3600 });
    res.json({ url: signedUrl });
  } catch (error) {
    next(error);
  }
});

 // DELETE /videos/:id
 // Deletes both metadata and S3 object
 
videoRouter.delete('/:id', checkAuth, async (req, res, next) => {
  try {
    const videoId = req.params.id;

    const itemResponse = await docClient.send(new GetCommand({
      TableName: myConfig.ddbTable,
      Key: { 'qut-username': getPartitionKey(req.userData.email), sortKey: getSortKey(videoId) }
    }));
    const videoItem = itemResponse.Item;
    if (!videoItem) return res.status(404).json({ error: 'Video not found' });

    await docClient.send(new DeleteCommand({
      TableName: myConfig.ddbTable,
      Key: { 'qut-username': getPartitionKey(req.userData.email), sortKey: getSortKey(videoId) }
    }));

    await s3Client.send(new DeleteObjectCommand({ Bucket: myConfig.s3Bucket, Key: videoItem.key }));
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

export default videoRouter;