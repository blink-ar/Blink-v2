import { MongoClient } from 'mongodb';
import { CATEGORY_SEO_INDEX, CATEGORY_SEO_INDEX_NAME } from '../api/category-seo.js';

const dbName = process.env.MONGODB_DB_NAME || 'benefitsV3';
const collectionName = 'merchant_assets';
const apply = process.argv.includes('--apply');
const uri = apply ? process.env.MONGODB_URI : process.env.MONGODB_URI_READ_ONLY || process.env.MONGODB_URI;
const options = { name: CATEGORY_SEO_INDEX_NAME, partialFilterExpression: { benefitCount: { $gt: 0 } } };

if (!uri) {
  console.error(apply ? 'Falta MONGODB_URI con permiso para crear índices.' : 'Falta MONGODB_URI_READ_ONLY o MONGODB_URI.');
  process.exitCode = 1;
} else {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    const collection = client.db(dbName).collection(collectionName);
    if (apply) {
      const name = await collection.createIndex(CATEGORY_SEO_INDEX, options);
      console.log(`Índice disponible: ${dbName}.${collectionName} / ${name}`);
    } else {
      const indexes = await collection.indexes();
      console.log(JSON.stringify({
        collection: `${dbName}.${collectionName}`,
        expected: { key: CATEGORY_SEO_INDEX, ...options },
        installed: indexes.find(index => index.name === CATEGORY_SEO_INDEX_NAME) ?? null,
      }, null, 2));
    }
  } catch (error) {
    console.error(`No se pudo verificar o crear el índice: ${error.codeName || error.name}`);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}
