'use strict';

const git = require('./git-provider.js');
const { GITHUB_API_VERSION } = git;
const LIST_CACHE_MS = 20_000;
const MAX_PROMPT_CHARS = 10_000;
const MAX_CATALOG_BYTES = 8 * 1024 * 1024;
const titleCollator = new Intl.Collator('pl', { sensitivity: 'base' });
const MAX_LESSON_BYTES = 512 * 1024;
const MAX_PROMPT_BYTES = 256 * 1024;
const MAX_EXAM_BYTES = 2 * 1024 * 1024;
const MAX_PRESENTATION_BYTES = 2 * 1024 * 1024;
const MAX_QUIZ_BYTES = 2 * 1024 * 1024;
const MAX_QUESTION_BANK_BYTES = 5 * 1024 * 1024;
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
const MAX_MEDIA_UPLOAD_BYTES = 4 * 1024 * 1024;
const MEDIA_READ_CACHE_MS = 5 * 60 * 1000;
const MAX_MEDIA_READ_CACHE_BYTES = 24 * 1024 * 1024;
const SAFE_REPOSITORY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SAFE_REPOSITORY_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SAFE_TOKEN_ENV = /^(?:GITHUB_CONTENT_TOKEN|GITHUB_TOKEN|GITEA_TOKEN)(?:_[A-Z0-9][A-Z0-9_]*)?$/;
const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;
const SAFE_ROOT = /^(?:[A-Za-z0-9][A-Za-z0-9_.-]*\/)*[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const SAFE_LESSON_FILENAME = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_.-]{0,79}\.md$/i;
const SAFE_PROMPT_FILENAME = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_.-]{0,79}\.(json|txt)$/i;
const SAFE_EXAM_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const SAFE_QUESTION_BANK_FILENAME = /^question-bank\.json$/;
const SAFE_MEDIA_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const SAFE_MEDIA_FILENAME = /^[a-z0-9][a-z0-9_.-]{0,99}\.(?:png|jpe?g|webp|gif|svg)$/;
const SAFE_LOCAL_MEDIA_REF = /^photos\/[a-z0-9][a-z0-9_.-]{0,99}\.(?:png|jpe?g|webp|gif|svg)$/;
const SAFE_SHARED_MEDIA_REF = /^assets\/shared\/[a-z0-9][a-z0-9_.-]{0,99}\.(?:png|jpe?g|webp|gif|svg)$/;
const SAFE_BANK_MEDIA_REF = /^bank-photos\/[a-z0-9][a-z0-9_.-]{0,99}\.(?:png|jpe?g|webp|gif|svg)$/;
const SAFE_SHA = /^[a-f0-9]{40,64}$/i;
const PROMPT_POINT_HEADER = /^::punkt[ \t]+([1-9]\d{0,3})[ \t]*$/i;
const SIMPLE_PROMPT_POINT_HEADER = /^([1-9]\d{0,3})[.)][ \t]+(.+)$/;
const listCache = new Map();
const mediaReadCache = new Map();
let mediaReadCacheBytes = 0;
const mutationQueues = new Map();
const MAX_REPOSITORIES = 20;
const STUDIO_ASSET_KINDS = Object.freeze([
  'lesson',
  'prompt',
  'exam',
  'presentation',
  'quiz'
]);

class ContentRepositoryError extends Error {
  constructor(code, status = 503) {
    super(code);
    this.name = 'ContentRepositoryError';
    this.code = code;
    this.status = status;
  }
}

function repositoryConfigs(env = process.env) {
  const provider = git.settings(env);
  const raw = cleanString(env[git.repositoriesEnvKey(env)]);
  if (!raw) return [legacyRepositoryConfig(env)];

  let entries;
  try {
    entries = JSON.parse(raw);
  } catch {
    throw new ContentRepositoryError('CONTENT_REPOSITORIES_INVALID', 503);
  }
  if (!Array.isArray(entries) || !entries.length || entries.length > MAX_REPOSITORIES) {
    throw new ContentRepositoryError('CONTENT_REPOSITORIES_INVALID', 503);
  }

  const seen = new Set();
  let defaultCount = 0;
  const configs = entries.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new ContentRepositoryError('CONTENT_REPOSITORIES_INVALID', 503);
    }
    const allowed = new Set(['id', 'label', 'repository', 'ref', 'root', 'tokenEnv', 'default', 'lessonMedia']);
    if (Object.keys(entry).some((key) => !allowed.has(key))) {
      throw new ContentRepositoryError('CONTENT_REPOSITORIES_INVALID', 503);
    }
    const id = cleanString(entry.id).toLowerCase();
    const label = cleanString(entry.label).slice(0, 80);
    const repository = cleanString(entry.repository);
    const ref = cleanString(entry.ref) || 'main';
    const root = cleanString(entry.root).replace(/^\/+|\/+$/g, '');
    const tokenEnv = cleanString(entry.tokenEnv) || git.tokenEnv(env);
    const isDefault = entry.default === true || (!index && !entries.some((item) => item && item.default === true));
    if (
      !SAFE_REPOSITORY_ID.test(id) ||
      seen.has(id) ||
      (id === 'default' && !isDefault) ||
      !label ||
      !SAFE_REPOSITORY.test(repository) ||
      !SAFE_REF.test(ref) ||
      (root && !SAFE_ROOT.test(root)) ||
      !SAFE_TOKEN_ENV.test(tokenEnv) ||
      (provider.provider === 'gitea' ? !tokenEnv.startsWith('GITEA_TOKEN') : tokenEnv.startsWith('GITEA_TOKEN')) ||
      (entry.default != null && typeof entry.default !== 'boolean') ||
      (entry.lessonMedia !== undefined && typeof entry.lessonMedia !== 'boolean')
    ) {
      throw new ContentRepositoryError('CONTENT_REPOSITORIES_INVALID', 503);
    }
    seen.add(id);
    if (isDefault) defaultCount += 1;
    const token = cleanString(env[tokenEnv]);
    return {
      id,
      label,
      default: isDefault,
      ...(entry.lessonMedia === true ? { lessonMedia: true } : {}),
      ...provider,
      configured: Boolean(token && provider.apiUrl),
      token,
      tokenEnv,
      repository,
      ref,
      root
    };
  });
  if (defaultCount !== 1 || configs.filter(config => config.lessonMedia).length > 1) {
    throw new ContentRepositoryError('CONTENT_REPOSITORIES_INVALID', 503);
  }
  return configs;
}

function legacyRepositoryConfig(env) {
  const provider = git.settings(env);
  const gitea = provider.provider === 'gitea';
  const token = cleanString(gitea ? env.GITEA_TOKEN : env.GITHUB_CONTENT_TOKEN || env.GITHUB_TOKEN);
  const repository = cleanString(gitea ? (env.GITEA_OWNER && env.GITEA_REPO ? `${env.GITEA_OWNER}/${env.GITEA_REPO}` : '') : env.GITHUB_CONTENT_REPOSITORY || (env.GITHUB_OWNER && env.GITHUB_REPO ? `${env.GITHUB_OWNER}/${env.GITHUB_REPO}` : ''));
  const ref = cleanString(gitea ? env.GITEA_BRANCH : env.GITHUB_CONTENT_REF || env.GITHUB_BRANCH) || 'main';
  const root = cleanString(gitea ? env.GITEA_CONTENT_ROOT : env.GITHUB_CONTENT_ROOT).replace(/^\/+|\/+$/g, '');
  return {
    ...provider,
    id: 'default',
    label: repository && SAFE_REPOSITORY.test(repository)
      ? repository.split('/')[1]
      : 'Główne repozytorium',
    default: true,
    configured: Boolean(
      token && provider.apiUrl &&
      SAFE_REPOSITORY.test(repository) &&
      SAFE_REF.test(ref) &&
      (!root || SAFE_ROOT.test(root))
    ),
    token,
    tokenEnv: gitea ? 'GITEA_TOKEN' : env.GITHUB_CONTENT_TOKEN ? 'GITHUB_CONTENT_TOKEN' : env.GITHUB_TOKEN ? 'GITHUB_TOKEN' : 'GITHUB_CONTENT_TOKEN',
    repository,
    ref,
    root
  };
}

function repositoryConfig(env = process.env, rawRepositoryId = '') {
  const configs = repositoryConfigs(env);
  const repositoryId = cleanString(rawRepositoryId).toLowerCase();
  if (repositoryId && !SAFE_REPOSITORY_ID.test(repositoryId)) {
    throw new ContentRepositoryError('INVALID_CONTENT_REPOSITORY', 400);
  }
  const selected = repositoryId
    ? repositoryId === 'default'
      ? configs.find((config) => config.default)
      : configs.find((config) => config.id === repositoryId)
    : configs.find((config) => config.default) || configs[0];
  if (!selected) throw new ContentRepositoryError('INVALID_CONTENT_REPOSITORY', 400);
  return selected;
}

function publicConfig(config) {
  return {
    provider: config.provider || 'github',
    configured: config.configured,
    tokenConfigured: Boolean(config.token),
    id: config.id,
    label: config.label,
    default: Boolean(config.default),
    ...(config.lessonMedia === true ? { lessonMedia: true } : {}),
    repository: SAFE_REPOSITORY.test(config.repository) ? config.repository : '',
    ref: SAFE_REF.test(config.ref) ? config.ref : '',
    root: !config.root || SAFE_ROOT.test(config.root) ? config.root : ''
  };
}

function publicConfiguration(env = process.env, repositoryId = '') {
  return publicConfig(repositoryConfig(env, repositoryId));
}

function publicConfigurations(env = process.env) {
  return repositoryConfigs(env).map(publicConfig);
}

function configFromOptions(options = {}) {
  if (options.config) {
    const repository = cleanString(options.config.repository);
    return {
      ...options.config,
      id: cleanString(options.config.id) || 'default',
      label: cleanString(options.config.label)
        || (SAFE_REPOSITORY.test(repository) ? repository.split('/')[1] : '')
        || 'Repozytorium',
      default: options.config.default !== false
    };
  }
  return repositoryConfig(options.env, options.repositoryId);
}

function assetDefinition(kind) {
  if (kind === 'lesson') {
    return {
      directory: 'lessons',
      maxBytes: MAX_LESSON_BYTES,
      pattern: SAFE_LESSON_FILENAME
    };
  }
  if (kind === 'prompt') {
    return {
      directory: 'prompts',
      maxBytes: MAX_PROMPT_BYTES,
      pattern: SAFE_PROMPT_FILENAME
    };
  }
  if (kind === 'exam') {
    return {
      directory: 'exams',
      maxBytes: MAX_EXAM_BYTES,
      pattern: SAFE_EXAM_ID,
      nestedFilename: 'exam.json'
    };
  }
  if (kind === 'presentation') {
    return {
      directory: 'presentations',
      maxBytes: MAX_PRESENTATION_BYTES,
      pattern: SAFE_EXAM_ID,
      nestedFilename: 'presentation.json'
    };
  }
  if (kind === 'quiz') {
    return {
      directory: 'quizzes',
      maxBytes: MAX_QUIZ_BYTES,
      pattern: SAFE_EXAM_ID,
      nestedFilename: 'quiz.json'
    };
  }
  if (kind === 'question_bank') {
    return {
      directory: 'exams',
      maxBytes: MAX_QUESTION_BANK_BYTES,
      pattern: SAFE_QUESTION_BANK_FILENAME
    };
  }
  throw new ContentRepositoryError('INVALID_CONTENT_KIND', 400);
}

function validateFilename(kind, rawFilename) {
  const filename = cleanString(rawFilename);
  const definition = assetDefinition(kind);
  if (!definition.pattern.test(filename)) {
    throw new ContentRepositoryError('INVALID_CONTENT_FILENAME', 400);
  }
  return filename;
}

function repositoryPath(config, relativePath) {
  const suffix = String(relativePath || '').replace(/^\/+/, '');
  return config.root ? `${config.root}/${suffix}` : suffix;
}

function apiUrl(config, relativePath, includeRef = true) {
  return git.apiUrl(config, repositoryPath(config, relativePath), includeRef);
}

async function githubRequest(config, relativePath, options = {}) {
  if (!config.configured) {
    throw new ContentRepositoryError('CONTENT_REPOSITORY_NOT_CONFIGURED', 503);
  }
  let response;
  try {
    response = await git.request(config, apiUrl(config, relativePath), { ...options, raw: Boolean(options.raw) });
    git.assertGiteaAccess(config, response);
  } catch (error) {
    throw new ContentRepositoryError(error.code || 'CONTENT_REPOSITORY_UNAVAILABLE', error.status || 503);
  }
  if (response.status === 401 || response.status === 403) {
    throw new ContentRepositoryError('GITHUB_CONTENT_TOKEN_REJECTED', 503);
  }
  if (response.status === 404) {
    throw new ContentRepositoryError(options.notFoundCode || 'CONTENT_REPOSITORY_NOT_FOUND', 404);
  }
  if (!response.ok) {
    throw new ContentRepositoryError('CONTENT_REPOSITORY_UNAVAILABLE', 503);
  }
  return response;
}

async function githubMutationRequest(config, relativePath, method, payload, options = {}) {
  if (!config.configured) {
    throw new ContentRepositoryError('CONTENT_REPOSITORY_NOT_CONFIGURED', 503);
  }
  let response;
  try {
    response = await git.request(config, apiUrl(config, relativePath, false), { ...options, method, body: payload });
    git.assertGiteaAccess(config, response);
  } catch (error) {
    throw new ContentRepositoryError(error.code || 'CONTENT_REPOSITORY_UNAVAILABLE', error.status || 503);
  }

  if (response.status === 401 || response.status === 403) {
    throw new ContentRepositoryError('GITHUB_CONTENT_WRITE_REJECTED', 503);
  }
  if (response.status === 404) {
    throw new ContentRepositoryError(
      options.fileExpected ? 'CONTENT_FILE_NOT_FOUND' : 'CONTENT_REPOSITORY_NOT_FOUND',
      404
    );
  }
  if (response.status === 409) {
    throw new ContentRepositoryError('CONTENT_WRITE_CONFLICT', 409);
  }
  if (response.status === 422) {
    throw new ContentRepositoryError(
      options.creating ? 'CONTENT_FILE_ALREADY_EXISTS' : 'CONTENT_WRITE_CONFLICT',
      409
    );
  }
  if (!response.ok) {
    throw new ContentRepositoryError('CONTENT_REPOSITORY_UNAVAILABLE', 503);
  }
  try {
    return await response.json();
  } catch {
    throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID', 503);
  }
}

async function readResponseBytes(response, maxBytes) {
  const declaredLength = Number(response.headers && response.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new ContentRepositoryError('CONTENT_FILE_TOO_LARGE', 413);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > maxBytes) {
    throw new ContentRepositoryError('CONTENT_FILE_TOO_LARGE', 413);
  }
  return buffer;
}

function decodeUtf8(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '');
  } catch {
    throw new ContentRepositoryError('CONTENT_FILE_INVALID', 422);
  }
}

async function readCatalog(config, options = {}) {
  let response;
  try {
    response = await githubRequest(config, 'catalog.json', {
      ...options,
      raw: true,
      notFoundCode: 'CONTENT_CATALOG_NOT_FOUND'
    });
  } catch (error) {
    if (error instanceof ContentRepositoryError && error.code === 'CONTENT_CATALOG_NOT_FOUND') {
      return {};
    }
    throw error;
  }
  const raw = decodeUtf8(await readResponseBytes(response, MAX_CATALOG_BYTES));
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ContentRepositoryError('CONTENT_CATALOG_INVALID', 422);
  }
  const assets = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? parsed.assets
    : null;
  return assets && typeof assets === 'object' && !Array.isArray(assets) ? assets : {};
}

function normalizeMetadata(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const tags = Array.isArray(source.tags)
    ? source.tags.map(value => cleanString(value).slice(0, 64)).filter(Boolean).slice(0, 12)
    : [];
  return {
    title: cleanString(source.title).slice(0, 160),
    description: cleanString(source.description).slice(0, 500),
    tags
  };
}

function titleFromFilename(filename) {
  const stem = String(filename || '').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
  if (!stem) return filename;
  return stem.charAt(0).toLocaleUpperCase('pl') + stem.slice(1);
}

async function verifyContentRoot(config, options = {}) {
  // A missing material folder is normal for a new library. First establish
  // that its parent exists so a bad token/repository/ref cannot look empty.
  try {
    const response = await githubRequest(config, '', { ...options, raw: false, notFoundCode: 'CONTENT_ROOT_NOT_FOUND' });
    let entries;
    try { entries = await response.json(); }
    catch { throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID'); }
    if (!Array.isArray(entries)) throw new ContentRepositoryError('CONTENT_REPOSITORY_ROOT_NOT_DIRECTORY', 400);
    return;
  } catch (error) {
    if (error.code !== 'CONTENT_ROOT_NOT_FOUND') throw error;
  }
  // Only a missing parent needs extra diagnosis. The normal empty-folder case
  // above costs one shared read for the whole Studio bootstrap, not per kind.
  for (const [resource, pathname, notFoundCode] of [
    ['', '', 'CONTENT_REPOSITORY_NOT_FOUND'],
    ['branches', config.ref, 'CONTENT_REPOSITORY_BRANCH_NOT_FOUND']
  ]) {
    try {
      const response = await git.request(config, git.apiUrl(config, pathname, false, resource), { ...options, raw: false, method: 'GET' });
      git.assertGiteaAccess(config, response);
      if ([401, 403].includes(response.status)) throw new ContentRepositoryError('GITHUB_CONTENT_TOKEN_REJECTED');
      if (response.status === 404) throw new ContentRepositoryError(notFoundCode, 404);
      if (!response.ok) throw new ContentRepositoryError('CONTENT_REPOSITORY_UNAVAILABLE');
    } catch (error) {
      throw new ContentRepositoryError(error.code || 'CONTENT_REPOSITORY_UNAVAILABLE', error.status || 503);
    }
  }
  throw new ContentRepositoryError('CONTENT_ROOT_NOT_FOUND', 404);
}

async function listAssets(kind, options = {}) {
  const definition = assetDefinition(kind);
  const config = configFromOptions(options);
  if (!config.configured) {
    throw new ContentRepositoryError('CONTENT_REPOSITORY_NOT_CONFIGURED', 503);
  }
  const cacheKey = [git.cacheIdentity(config), config.id, kind, options.verifyNested === false ? 'candidates' : 'verified'].join(':');
  const cached = listCache.get(cacheKey);
  if (!options.force && cached && cached.expiresAt > Date.now()) {
    return cached.value.map((asset) => ({ ...asset, tags: [...asset.tags] }));
  }

  const directoryRequest = githubRequest(config, definition.directory, {
    ...options,
    notFoundCode: 'CONTENT_DIRECTORY_NOT_FOUND'
  }).catch(async (error) => {
    if (!(error instanceof ContentRepositoryError) || error.code !== 'CONTENT_DIRECTORY_NOT_FOUND') throw error;
    await (options.verifyRoot ? options.verifyRoot() : verifyContentRoot(config, options));
    return null;
  });
  const catalogRequest = typeof options.catalogLoader === 'function'
    ? options.catalogLoader()
    : Object.prototype.hasOwnProperty.call(options, 'catalog')
      ? Promise.resolve(options.catalog)
      : readCatalog(config, options);
  const [response, catalog] = await Promise.all([
    directoryRequest,
    catalogRequest
  ]);
  if (!response) {
    listCache.set(cacheKey, { expiresAt: Date.now() + LIST_CACHE_MS, value: [] });
    return [];
  }
  let entries;
  try {
    entries = await response.json();
  } catch {
    throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID', 503);
  }
  if (!Array.isArray(entries)) {
    throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID', 503);
  }
  const batchDefinitions = definition.nestedFilename && options.verifyNested !== false && entries.length >= 24;
  let definitionFiles;
  if (batchDefinitions) {
    const tree = await readDirectoryTree(config, definition.directory, options, true);
    definitionFiles = new Map(tree.filter(entry => entry.type === 'blob' && entry.path.split('/').length === 2 && entry.path.endsWith(`/${definition.nestedFilename}`))
      .map(entry => [entry.path.split('/')[0], entry]));
    entries = tree.filter(entry => entry.type === 'tree' && !entry.path.includes('/')).map(entry => ({ ...entry, type: 'dir', name: entry.path }));
  } else {
    entries = await completeMediaDirectory(config, { directory: definition.directory }, entries, options);
  }
  let usableEntries = entries.filter((entry) => {
    if (!entry || !definition.pattern.test(entry.name || '')) return false;
    if (definition.nestedFilename) return entry.type === 'dir';
    return entry.type === 'file'
      && Number.isFinite(Number(entry.size))
      && Number(entry.size) <= definition.maxBytes;
  });
  if (batchDefinitions) {
    usableEntries = usableEntries.filter(entry => {
      const file = definitionFiles.get(entry.name);
      if (!file || !Number.isFinite(Number(file.size)) || Number(file.size) > definition.maxBytes) return false;
      entry.examFile = file; return true;
    });
  } else if (definition.nestedFilename && options.verifyNested !== false) {
    const verified = [];
    for (let offset = 0; offset < usableEntries.length; offset += 12) {
      const batch = await Promise.all(usableEntries.slice(offset, offset + 12).map(async (entry) => {
        try {
          const examResponse = await githubRequest(config, `${definition.directory}/${entry.name}/${definition.nestedFilename}`, {
            ...options,
            notFoundCode: 'CONTENT_FILE_NOT_FOUND'
          });
          const file = await examResponse.json();
          if (!file || file.type !== 'file' || file.name !== definition.nestedFilename
            || !Number.isFinite(Number(file.size)) || Number(file.size) > definition.maxBytes) return null;
          return { ...entry, examFile: file };
        } catch (error) {
          if (error instanceof ContentRepositoryError && error.status === 404) return null;
          throw error;
        }
      }));
      verified.push(...batch.filter(Boolean));
    }
    usableEntries = verified;
  }
  const assets = usableEntries
    .map((entry) => {
      const path = definition.nestedFilename
        ? `${definition.directory}/${entry.name}/${definition.nestedFilename}`
        : `${definition.directory}/${entry.name}`;
      const metadata = normalizeMetadata(catalog[path]);
      return {
        id: `${kind}:${entry.name}`,
        kind,
        repositoryId: config.id,
        repositoryLabel: config.label,
        filename: entry.name,
        path,
        title: metadata.title || titleFromFilename(entry.name),
        description: metadata.description,
        tags: metadata.tags,
        size: definition.nestedFilename ? Number(entry.examFile?.size || 0) : Number(entry.size),
        sha: cleanString(definition.nestedFilename ? (entry.examFile?.sha || entry.sha) : entry.sha)
      };
    })
    .sort((left, right) => titleCollator.compare(left.title, right.title));

  listCache.set(cacheKey, {
    expiresAt: Date.now() + LIST_CACHE_MS,
    value: assets
  });
  return assets.map((asset) => ({ ...asset, tags: [...asset.tags] }));
}

async function listAssetBundle(rawKinds = STUDIO_ASSET_KINDS, rawOptions = {}) {
  const kinds = Array.isArray(rawKinds) ? rawKinds : STUDIO_ASSET_KINDS;
  const options = Array.isArray(rawKinds) ? rawOptions : rawKinds;
  if (!kinds.length || !options || typeof options !== 'object' || Array.isArray(options)) {
    throw new ContentRepositoryError('INVALID_CONTENT_KIND', 400);
  }
  const normalizedKinds = [...new Set(kinds.map(cleanString))];
  normalizedKinds.forEach(assetDefinition);
  const config = configFromOptions(options);
  if (!config.configured) {
    throw new ContentRepositoryError('CONTENT_REPOSITORY_NOT_CONFIGURED', 503);
  }

  // Every uncached list shares this lazy promise. Directory requests still start
  // in parallel, while a fully cached bundle avoids catalog.json altogether.
  let catalogRequest = null;
  const catalogLoader = () => {
    if (!catalogRequest) catalogRequest = readCatalog(config, options);
    return catalogRequest;
  };
  let rootCheck = null;
  const verifyRoot = () => {
    if (!rootCheck) rootCheck = verifyContentRoot(config, options);
    return rootCheck;
  };
  const entries = await Promise.all(normalizedKinds.map(async (kind) => [
    kind,
    await listAssets(kind, { ...options, config, catalogLoader, verifyRoot })
  ]));
  return Object.fromEntries(entries);
}

async function readAsset(kind, rawFilename, options = {}) {
  const definition = assetDefinition(kind);
  const filename = validateFilename(kind, rawFilename);
  const config = configFromOptions(options);
  const relativePath = definition.nestedFilename
    ? `${definition.directory}/${filename}/${definition.nestedFilename}`
    : `${definition.directory}/${filename}`;
  const response = await githubRequest(config, relativePath, {
    ...options,
    raw: true,
    notFoundCode: 'CONTENT_FILE_NOT_FOUND'
  });
  const content = decodeUtf8(await readResponseBytes(response, definition.maxBytes));
  return {
    kind,
    repositoryId: config.id,
    repositoryLabel: config.label,
    filename,
    content,
    sha: cleanString(response.headers && response.headers.get('etag')).replace(/^W\/|"/g, '')
  };
}

function validateExpectedSha(rawSha, required = false) {
  const sha = cleanString(rawSha);
  if ((!sha && required) || (sha && !SAFE_SHA.test(sha))) {
    throw new ContentRepositoryError('INVALID_CONTENT_SHA', 400);
  }
  return sha.toLowerCase();
}

function extractJsonPrompt(value) {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    return value.filter((item) => typeof item === 'string').join('\n').trim();
  }
  if (value && typeof value === 'object') {
    for (const key of ['prompt', 'instructions', 'instruction', 'system', 'systemInstruction', 'text', 'value', 'content']) {
      const candidate = value[key];
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
      if (Array.isArray(candidate)) {
        const joined = candidate.filter((item) => typeof item === 'string').join('\n').trim();
        if (joined) return joined;
      }
    }
  }
  return '';
}

function validateTxtPrompt(content) {
  const text = String(content || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const usesExplicitHeaders = lines.some((line) => PROMPT_POINT_HEADER.test(line));
  const seen = new Set();
  let currentNumber = null;
  let currentLines = [];

  const saveCurrent = () => {
    if (currentNumber === null) return;
    const value = currentLines.join('\n').trim();
    if (!value || value.length > MAX_PROMPT_CHARS || seen.has(currentNumber)) {
      throw new ContentRepositoryError('PROMPT_FILE_INVALID', 422);
    }
    seen.add(currentNumber);
  };

  for (const line of lines) {
    const header = usesExplicitHeaders
      ? PROMPT_POINT_HEADER.exec(line)
      : SIMPLE_PROMPT_POINT_HEADER.exec(line);
    if (header) {
      saveCurrent();
      currentNumber = Number(header[1]);
      currentLines = usesExplicitHeaders ? [] : [header[2].trim()];
      continue;
    }
    if (currentNumber === null) {
      if (line.trim()) throw new ContentRepositoryError('PROMPT_FILE_INVALID', 422);
      continue;
    }
    currentLines.push(line);
  }
  saveCurrent();
  if (!seen.size) throw new ContentRepositoryError('PROMPT_FILE_INVALID', 422);
}

function validateAssetContent(kind, filename, rawContent) {
  const definition = assetDefinition(kind);
  if (typeof rawContent !== 'string' || rawContent.includes('\0') || !rawContent.trim()) {
    throw new ContentRepositoryError('CONTENT_FILE_INVALID', 422);
  }
  const bytes = Buffer.byteLength(rawContent, 'utf8');
  if (bytes > definition.maxBytes) {
    throw new ContentRepositoryError('CONTENT_FILE_TOO_LARGE', 413);
  }
  if (kind === 'prompt') {
    if (/\.json$/i.test(filename)) {
      let parsed;
      try {
        parsed = JSON.parse(rawContent.replace(/^\uFEFF/, ''));
      } catch {
        throw new ContentRepositoryError('PROMPT_FILE_INVALID', 422);
      }
      const prompt = extractJsonPrompt(parsed);
      if (!prompt || prompt.length > MAX_PROMPT_CHARS) {
        throw new ContentRepositoryError('PROMPT_FILE_INVALID', 422);
      }
    } else {
      validateTxtPrompt(rawContent);
    }
  } else if (kind === 'exam') {
    let parsed;
    try { parsed = JSON.parse(rawContent.replace(/^\uFEFF/, '')); }
    catch { throw new ContentRepositoryError('EXAM_FILE_INVALID', 422); }
    const { validateDefinition } = require('./exam-common.js');
    const validation = validateDefinition(parsed, filename, { allowDraft: parsed.status === 'draft' });
    if (!validation.valid) throw new ContentRepositoryError(validation.errors[0]?.code || 'EXAM_FILE_INVALID', 422);
  } else if (kind === 'question_bank') {
    let parsed;
    try { parsed = JSON.parse(rawContent.replace(/^\uFEFF/, '')); }
    catch { throw new ContentRepositoryError('QUESTION_BANK_INVALID', 422); }
    const { validateQuestionBank } = require('./exam-common.js');
    const validation = validateQuestionBank(parsed);
    if (!validation.valid) {
      throw new ContentRepositoryError(validation.errors[0]?.code || 'QUESTION_BANK_INVALID', 422);
    }
  } else if (kind === 'presentation') {
    let parsed;
    try { parsed = JSON.parse(rawContent.replace(/^\uFEFF/, '')); }
    catch { throw new ContentRepositoryError('PRESENTATION_FILE_INVALID', 422); }
    const { validateDefinition } = require('./presentation-common.js');
    const validation = validateDefinition(parsed, filename);
    if (!validation.valid) {
      throw new ContentRepositoryError(validation.errors[0]?.code || 'PRESENTATION_FILE_INVALID', 422);
    }
  } else if (kind === 'quiz') {
    let parsed;
    try { parsed = JSON.parse(rawContent.replace(/^\uFEFF/, '')); }
    catch { throw new ContentRepositoryError('QUIZ_FILE_INVALID', 422); }
    const { validateDefinition } = require('./quiz-common.js');
    const validation = validateDefinition(parsed, filename);
    if (!validation.valid) {
      throw new ContentRepositoryError('QUIZ_FILE_INVALID', 422);
    }
  }
  return rawContent;
}

function mutationResult(data, fallbackSha = '') {
  const source = data && typeof data === 'object' ? data : {};
  const content = source.content && typeof source.content === 'object' ? source.content : {};
  const commit = source.commit && typeof source.commit === 'object' ? source.commit : {};
  return {
    sha: cleanString(content.sha) || fallbackSha,
    commitSha: cleanString(commit.sha),
    commitUrl: cleanString(commit.html_url)
  };
}

function enqueueMutation(config, task) {
  const key = git.cacheIdentity(config);
  const previous = mutationQueues.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(task);
  mutationQueues.set(key, current);
  return current.finally(() => {
    if (mutationQueues.get(key) === current) mutationQueues.delete(key);
  });
}

async function saveAsset(kind, rawFilename, rawContent, options = {}) {
  const definition = assetDefinition(kind);
  const filename = validateFilename(kind, rawFilename);
  const content = validateAssetContent(kind, filename, rawContent);
  const expectedSha = validateExpectedSha(options.expectedSha, false);
  const config = configFromOptions(options);
  const creating = !expectedSha;
  const payload = {
    message: creating
      ? `Add ${definition.nestedFilename ? `${definition.directory}/${filename}/${definition.nestedFilename}` : `${definition.directory}/${filename}`} from ChemDisk Studio`
      : `Update ${definition.nestedFilename ? `${definition.directory}/${filename}/${definition.nestedFilename}` : `${definition.directory}/${filename}`} from ChemDisk Studio`,
    content: Buffer.from(content, 'utf8').toString('base64'),
    branch: config.ref
  };
  if (expectedSha) payload.sha = expectedSha;

  return enqueueMutation(config, async () => {
    const data = await githubMutationRequest(
      config,
      definition.nestedFilename
        ? `${definition.directory}/${filename}/${definition.nestedFilename}`
        : `${definition.directory}/${filename}`,
      'PUT',
      payload,
      {
        ...options,
        creating,
        fileExpected: Boolean(expectedSha)
      }
    );
    listCache.clear();
    const revision = mutationResult(data);
    if ((kind === 'exam' || kind === 'question_bank') && !SAFE_SHA.test(revision.sha)) {
      // Some Git servers return only the commit. The previous file SHA cannot
      // identify the new draft, nor can a later edit by a different author.
      const current = await readAsset(kind, filename, { ...options, config });
      if (current.content !== content.replace(/^\uFEFF/, '')) {
        throw new ContentRepositoryError('CONTENT_WRITE_CONFLICT', 409);
      }
      if (!SAFE_SHA.test(current.sha)) throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID', 503);
      revision.sha = current.sha;
    }
    return {
      kind,
      repositoryId: config.id,
      repositoryLabel: config.label,
      filename,
      created: creating,
      ...revision,
      sha: revision.sha || expectedSha
    };
  });
}

async function deleteAsset(kind, rawFilename, rawSha, options = {}) {
  const definition = assetDefinition(kind);
  const filename = validateFilename(kind, rawFilename);
  const expectedSha = validateExpectedSha(rawSha, true);
  const config = configFromOptions(options);

  return enqueueMutation(config, async () => {
    const data = await githubMutationRequest(
      config,
      definition.nestedFilename
        ? `${definition.directory}/${filename}/${definition.nestedFilename}`
        : `${definition.directory}/${filename}`,
      'DELETE',
      {
        message: `Delete ${definition.nestedFilename ? `${definition.directory}/${filename}/${definition.nestedFilename}` : `${definition.directory}/${filename}`} from ChemDisk Studio`,
        sha: expectedSha,
        branch: config.ref
      },
      {
        ...options,
        fileExpected: true
      }
    );
    listCache.clear();
    return {
      kind,
      repositoryId: config.id,
      repositoryLabel: config.label,
      filename,
      deleted: true,
      ...mutationResult(data)
    };
  });
}

function mediaMimeType(rawFilename) {
  const extension = (cleanString(rawFilename).match(/\.([A-Za-z0-9]+)$/) || [])[1]?.toLowerCase();
  return ({
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    svg: 'image/svg+xml'
  })[extension] || '';
}

function mediaReadCacheKey(config, directory, filename) {
  return `${git.cacheIdentity(config)}:${directory}/${filename}`;
}

function removeMediaReadCache(key) {
  const cached = mediaReadCache.get(key);
  if (!cached) return;
  mediaReadCacheBytes = Math.max(0, mediaReadCacheBytes - cached.buffer.byteLength);
  mediaReadCache.delete(key);
}

function cachedMedia(key) {
  const cached = mediaReadCache.get(key);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    removeMediaReadCache(key);
    return null;
  }
  mediaReadCache.delete(key);
  mediaReadCache.set(key, cached);
  return cached;
}

function cacheMedia(key, buffer, mimeType, sha) {
  removeMediaReadCache(key);
  const entry = { buffer, mimeType, sha: sha || '', expiresAt: Date.now() + MEDIA_READ_CACHE_MS };
  mediaReadCache.set(key, entry);
  mediaReadCacheBytes += buffer.byteLength;
  while (mediaReadCacheBytes > MAX_MEDIA_READ_CACHE_BYTES && mediaReadCache.size > 1) {
    removeMediaReadCache(mediaReadCache.keys().next().value);
  }
}

function mediaLocation(rawScope, rawMaterialKind, rawMaterialId) {
  const scope = cleanString(rawScope).toLowerCase() || 'local';
  if (scope === 'shared') {
    return {
      scope,
      materialKind: 'shared',
      materialId: '',
      directory: 'assets/shared',
      referencePrefix: 'assets/shared/'
    };
  }
  if (scope !== 'local') throw new ContentRepositoryError('INVALID_MEDIA_SCOPE', 400);
  const materialKind = cleanString(rawMaterialKind).toLowerCase();
  if (materialKind === 'question_bank') {
    if (rawMaterialId !== 'question-bank.json') throw new ContentRepositoryError('INVALID_MEDIA_OWNER', 400);
    return { scope, materialKind, materialId: rawMaterialId, directory: 'exams/.question-bank/photos', referencePrefix: 'bank-photos/' };
  }
  let materialId;
  let directory;
  if (materialKind === 'exam') {
    materialId = validateFilename('exam', rawMaterialId);
    directory = `exams/${materialId}/photos`;
  } else if (materialKind === 'lesson') {
    materialId = validateFilename('lesson', rawMaterialId);
    directory = `lessons/${materialId.replace(/\.md$/i, '')}/photos`;
  } else if (['presentation', 'quiz'].includes(materialKind)) {
    materialId = cleanString(rawMaterialId).toLowerCase();
    if (!SAFE_MEDIA_ID.test(materialId)) {
      throw new ContentRepositoryError('INVALID_MEDIA_OWNER', 400);
    }
    directory = `${materialKind === 'presentation' ? 'presentations' : 'quizzes'}/${materialId}/photos`;
  } else {
    throw new ContentRepositoryError('INVALID_MEDIA_OWNER', 400);
  }
  return { scope, materialKind, materialId, directory, referencePrefix: 'photos/' };
}

function validateMediaReference(location, rawReference) {
  const reference = cleanString(rawReference).toLowerCase();
  const valid = location.scope === 'shared'
    ? SAFE_SHARED_MEDIA_REF.test(reference)
    : location.materialKind === 'question_bank' ? SAFE_BANK_MEDIA_REF.test(reference) : SAFE_LOCAL_MEDIA_REF.test(reference);
  if (!valid || !reference.startsWith(location.referencePrefix)) {
    throw new ContentRepositoryError('INVALID_MEDIA_REFERENCE', 400);
  }
  return reference;
}

function safeSvg(buffer) {
  let source;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '').trim();
  } catch {
    throw new ContentRepositoryError('MEDIA_INVALID', 422);
  }
  source = source.replace(/^<\?xml(?:\s[^?>]*)?\?>\s*/i, '');
  if (!/^<svg(?:\s|>)/i.test(source)) throw new ContentRepositoryError('MEDIA_INVALID', 422);
  const unsafe = [
    /<\s*(?:script|foreignObject|iframe|object|embed|audio|video|style|link|meta)\b/i,
    /\son[a-z]+\s*=/i,
    /(?:href|xlink:href)\s*=\s*["']\s*(?:https?:|\/\/|data:|javascript:)/i,
    /(?:url\s*\(|@import|javascript:|data:text\/html)/i,
    /<!DOCTYPE|<!ENTITY/i
  ];
  if (unsafe.some((pattern) => pattern.test(source))) {
    throw new ContentRepositoryError('MEDIA_SVG_UNSAFE', 422);
  }
  return Buffer.from(source, 'utf8');
}

function decodeMedia(rawFilename, rawBase64, rawMimeType) {
  const filename = cleanString(rawFilename).toLowerCase();
  const contentBase64 = cleanString(rawBase64);
  const requestedMimeType = cleanString(rawMimeType).toLowerCase();
  if (!SAFE_MEDIA_FILENAME.test(filename)) {
    throw new ContentRepositoryError('INVALID_MEDIA_REFERENCE', 400);
  }
  if (
    !contentBase64
    || contentBase64.length > Math.ceil(MAX_MEDIA_UPLOAD_BYTES * 4 / 3) + 8
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(contentBase64)
  ) {
    throw new ContentRepositoryError('MEDIA_INVALID', 422);
  }
  let buffer = Buffer.from(contentBase64, 'base64');
  if (!buffer.length) throw new ContentRepositoryError('MEDIA_INVALID', 422);
  if (buffer.byteLength > MAX_MEDIA_UPLOAD_BYTES) {
    throw new ContentRepositoryError('CONTENT_FILE_TOO_LARGE', 413);
  }
  let mimeType = '';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) mimeType = 'image/png';
  else if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) mimeType = 'image/jpeg';
  else if (['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'))) mimeType = 'image/gif';
  else if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') mimeType = 'image/webp';
  else if (/^\s*(?:<\?xml[^>]*>\s*)?<svg(?:\s|>)/i.test(buffer.subarray(0, Math.min(buffer.length, 512)).toString('utf8'))) {
    mimeType = 'image/svg+xml';
    buffer = safeSvg(buffer);
  }
  if (!mimeType || (requestedMimeType && requestedMimeType !== mimeType)) {
    throw new ContentRepositoryError('MEDIA_INVALID', 422);
  }
  const extension = filename.split('.').pop();
  const validExtension = mimeType === 'image/jpeg'
    ? ['jpg', 'jpeg'].includes(extension)
    : mimeType === 'image/svg+xml'
      ? extension === 'svg'
      : extension === mimeType.split('/')[1];
  if (!validExtension) throw new ContentRepositoryError('MEDIA_INVALID', 422);
  return { filename, buffer, mimeType };
}

// One small index per folder stores library labels; media paths stay stable.
const MEDIA_INDEX_FILENAME = '.media-library.json';
const MAX_MEDIA_INDEX_BYTES = 1024 * 1024;

function mediaCreatedAt(filename, value) {
  const explicit = Date.parse(value || '');
  if (Number.isFinite(explicit)) return new Date(explicit).toISOString();
  const match = /-([a-z0-9]{8,10})-[a-z0-9]{5}\.[^.]+$/i.exec(filename);
  const timestamp = match ? parseInt(match[1], 36) : 0;
  return timestamp >= Date.UTC(2020, 0, 1) && timestamp <= Date.now() + 86400000
    ? new Date(timestamp).toISOString() : '';
}

async function readMediaIndex(config, location, options) {
  let response;
  try {
    response = await githubRequest(config, `${location.directory}/${MEDIA_INDEX_FILENAME}`, {
      ...options, notFoundCode: 'MEDIA_INDEX_NOT_FOUND'
    });
  } catch (error) {
    if (error.code === 'MEDIA_INDEX_NOT_FOUND') return { sha: '', names: Object.create(null) };
    throw error;
  }
  const entry = await response.json();
  if (!SAFE_SHA.test(entry?.sha || '') || entry.encoding !== 'base64'
    || typeof entry.content !== 'string' || entry.content.length > MAX_MEDIA_INDEX_BYTES * 1.4) {
    throw new ContentRepositoryError('MEDIA_INDEX_INVALID', 422);
  }
  let parsed;
  try { parsed = JSON.parse(Buffer.from(entry.content, 'base64').toString('utf8')); }
  catch { throw new ContentRepositoryError('MEDIA_INDEX_INVALID', 422); }
  if (parsed?.version !== 1 || !parsed.names || typeof parsed.names !== 'object' || Array.isArray(parsed.names)) {
    throw new ContentRepositoryError('MEDIA_INDEX_INVALID', 422);
  }
  const names = Object.create(null);
  for (const [key, value] of Object.entries(parsed.names)) {
    if (SAFE_MEDIA_FILENAME.test(key) && typeof value === 'string' && value.length <= 120) names[key] = value;
  }
  return { sha: entry.sha, names };
}

async function renameMedia(rawScope, rawMaterialKind, rawMaterialId, rawReference, rawName, rawSha, options = {}) {
  const location = mediaLocation(rawScope, rawMaterialKind, rawMaterialId);
  const reference = validateMediaReference(location, rawReference);
  const expectedSha = validateExpectedSha(rawSha, true);
  const displayName = cleanString(rawName).normalize('NFC');
  if (!displayName || displayName.length > 120 || /[\u0000-\u001f\u007f]/.test(displayName)) {
    throw new ContentRepositoryError('INVALID_MEDIA_NAME', 400);
  }
  const config = configFromOptions(options);
  const filename = reference.slice(location.referencePrefix.length);
  return enqueueMutation(config, async () => {
    const response = await githubRequest(config, `${location.directory}/${filename}`, { ...options, notFoundCode: 'CONTENT_FILE_NOT_FOUND' });
    const entry = await response.json();
    if (entry?.sha !== expectedSha) throw new ContentRepositoryError('CONTENT_WRITE_CONFLICT', 409);
    // Optimistic writes also protect against a different Function updating another name.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const index = await readMediaIndex(config, location, options);
      index.names[filename] = displayName;
      const content = Buffer.from(JSON.stringify({ version: 1, names: index.names }) + '\n');
      if (content.length > MAX_MEDIA_INDEX_BYTES) throw new ContentRepositoryError('CONTENT_FILE_TOO_LARGE', 413);
      try {
        await githubMutationRequest(config, `${location.directory}/${MEDIA_INDEX_FILENAME}`, 'PUT', {
          message: `Label ${location.directory}/${filename} from ChemDisk Media Manager`,
          content: content.toString('base64'), branch: config.ref, ...(index.sha ? { sha: index.sha } : {})
        }, { ...options, creating: !index.sha, fileExpected: Boolean(index.sha) });
        return { reference, filename, displayName, sha: expectedSha, repositoryId: config.id };
      } catch (error) {
        if (attempt === 2 || !['CONTENT_WRITE_CONFLICT', 'CONTENT_FILE_ALREADY_EXISTS'].includes(error.code)) throw error;
      }
    }
  });
}

// Read only the requested content directory. Gitea paginates trees; GitHub
// truncates recursive trees explicitly, so never return an incomplete catalog.
async function readDirectoryTree(config, directory, options, recursive = false, knownSha = '') {
  if (SAFE_SHA.test(knownSha)) return readTree(config, knownSha, options, recursive);
  const parts = directory.split('/');
  const name = parts.pop();
  const parent = await (await githubRequest(config, parts.join('/'), options)).json();
  const folder = Array.isArray(parent) && parent.find(entry => entry.type === 'dir' && entry.name === name);
  if (!SAFE_SHA.test(folder?.sha || '')) throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID');
  return readTree(config, folder.sha, options, recursive);
}
async function readTree(config, sha, options, recursive) {
  const entries = [], pages = new Set();
  for (let page = 1; ; page++) {
    const url = git.apiUrl(config, sha, false, 'git/trees');
    if (recursive) url.searchParams.set('recursive', config.provider === 'gitea' ? 'true' : '1');
    if (config.provider === 'gitea') { url.searchParams.set('page', page); url.searchParams.set('per_page', '1000'); }
    const response = await git.request(config, url, options);
    if (!response.ok) throw new ContentRepositoryError('CONTENT_REPOSITORY_UNAVAILABLE');
    const tree = await response.json();
    if (!Array.isArray(tree.tree)) throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID');
    const signature = tree.tree.map(entry => `${entry.path}:${entry.sha}`).join('|');
    if (pages.has(signature)) throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID');
    pages.add(signature); entries.push(...tree.tree);
    if (!tree.truncated) return entries;
    if (config.provider !== 'gitea' || !tree.tree.length) throw new ContentRepositoryError('CONTENT_DIRECTORY_TOO_LARGE', 422);
  }
}
async function completeMediaDirectory(config, location, entries, options) {
  if (entries.length < 1000) return entries;
  const tree = await readDirectoryTree(config, location.directory, options, false, location.directorySha);
  return tree.filter(entry => ['blob', 'tree'].includes(entry.type) && !entry.path.includes('/'))
    .map(entry => ({ ...entry, type: entry.type === 'tree' ? 'dir' : 'file', name: entry.path }));
}

const thumbnailFilename = filename => `${filename}.webp`;
const thumbnailRelativePath = filename => `.thumbs/${thumbnailFilename(filename)}`;

async function listMedia(rawScope, rawMaterialKind, rawMaterialId, options = {}) {
  const location = mediaLocation(rawScope, rawMaterialKind, rawMaterialId);
  const config = configFromOptions(options);
  let response;
  try {
    response = await githubRequest(config, location.directory, {
      ...options,
      notFoundCode: 'MEDIA_DIRECTORY_NOT_FOUND'
    });
  } catch (error) {
    if (error instanceof ContentRepositoryError && error.code === 'MEDIA_DIRECTORY_NOT_FOUND') return [];
    throw error;
  }
  let entries;
  try { entries = await response.json(); }
  catch { throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID', 503); }
  if (!Array.isArray(entries)) throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID', 503);
  entries = await completeMediaDirectory(config, location, entries, options);
  const thumbFolder = entries.find(entry => entry?.name === '.thumbs');
  // Some provider listings omit dot folders. Also probe them on an explicit refresh.
  const probe = (options.force || config.provider === 'gitea')
    && entries.some(entry => entry?.type === 'file' && /\.(png|jpe?g|webp|gif)$/i.test(entry.name));
  let thumbnailNames = new Set();
  if (thumbFolder || probe) {
    try {
      const directory = `${location.directory}/.thumbs`;
      const response = await githubRequest(config, directory, { ...options, notFoundCode: 'CONTENT_FILE_NOT_FOUND' });
      const values = await response.json();
      if (!Array.isArray(values)) throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID', 503);
      const all = await completeMediaDirectory(config, { directory, directorySha: thumbFolder?.sha }, values, options);
      thumbnailNames = new Set(all.filter(entry => entry.type === 'file' && entry.size !== 0).map(entry => entry.name));
    } catch (error) {
      // An unreadable or inconsistent listing is not proof that all thumbnails are absent.
      if (thumbFolder || error.code !== 'CONTENT_FILE_NOT_FOUND') thumbnailNames = null;
    }
  }
  const index = entries.some((entry) => entry.name === MEDIA_INDEX_FILENAME)
    ? await readMediaIndex(config, location, options) : { names: {} };
  return entries
    .filter((entry) => entry?.type === 'file' && SAFE_MEDIA_FILENAME.test(cleanString(entry.name).toLowerCase()))
    .map((entry) => {
      const filename = cleanString(entry.name).toLowerCase();
      return {
        id: `${location.scope}:${location.materialKind}:${location.materialId}:${filename}`,
        scope: location.scope,
        materialKind: location.materialKind,
        materialId: location.materialId,
        repositoryId: config.id,
        repositoryLabel: config.label,
        filename,
        displayName: index.names[filename] || filename,
        createdAt: mediaCreatedAt(filename, entry.created_at),
        reference: `${location.referencePrefix}${filename}`,
        path: `${location.directory}/${filename}`,
        mimeType: mediaMimeType(filename),
        hasThumbnail: thumbnailNames ? thumbnailNames.has(thumbnailFilename(filename)) : null,
        size: Number(entry.size) || 0,
        sha: cleanString(entry.sha)
      };
    })
    .sort((left, right) => (right.createdAt || '').localeCompare(left.createdAt || '')
      || left.displayName.localeCompare(right.displayName, 'pl', { sensitivity: 'base' }));
}

// Lesson documents are immutable and kept out of the image and thumbnail indexes.
function lessonPdfPath(owner, reference) {
  const filename=validateFilename('lesson',owner);
  if (typeof reference!=='string' || !/^documents\/[a-f0-9]{64}\.pdf$/.test(reference)) {
    throw new ContentRepositoryError('INVALID_PDF_REFERENCE',400);
  }
  return `lessons/${filename.replace(/\.md$/i,'')}/${reference}`;
}
function checkPdf(buffer) {
  if (buffer.length>MAX_MEDIA_UPLOAD_BYTES) throw new ContentRepositoryError('CONTENT_FILE_TOO_LARGE',413);
  if (!/^%PDF-\d\.\d/.test(buffer.subarray(0,8).toString('ascii')) ||
      !buffer.subarray(-2048).includes('%%EOF')) throw new ContentRepositoryError('PDF_INVALID',422);
  return 'documents/'+require('node:crypto').createHash('sha256').update(buffer).digest('hex')+'.pdf';
}
async function readLessonPdf(owner,reference,options={}) {
  const path=lessonPdfPath(owner,reference);
  const response=await githubRequest(configFromOptions(options),path,{...options,raw:true,notFoundCode:'CONTENT_FILE_NOT_FOUND'});
  const buffer=await readResponseBytes(response,MAX_MEDIA_UPLOAD_BYTES);
  if(checkPdf(buffer)!==reference) throw new ContentRepositoryError('PDF_INVALID',422);
  return {buffer,mimeType:'application/pdf',sha:reference.slice(10,-4)};
}
async function saveLessonPdf(owner,encoded,options={}) {
  if (typeof encoded!=='string' || encoded.length>Math.ceil(MAX_MEDIA_UPLOAD_BYTES/3)*4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new ContentRepositoryError('PDF_INVALID',422);
  const buffer=Buffer.from(encoded,'base64');
  if (buffer.toString('base64')!==encoded) throw new ContentRepositoryError('PDF_INVALID',422);
  const reference=checkPdf(buffer);
  const path=lessonPdfPath(owner,reference);
  const config=configFromOptions(options);
  return enqueueMutation(config,async()=>{
    try {
      await githubMutationRequest(config,path,'PUT',{
        message:'Add PDF to '+owner, content:encoded, branch:config.ref
      },{...options,creating:true,fileExpected:false});
    } catch (error) {
      // Only treat an existing file as a successful retry after verifying it.
      if (!['CONTENT_FILE_ALREADY_EXISTS','CONTENT_WRITE_CONFLICT'].includes(error.code)) throw error;
      await readLessonPdf(owner,reference,options);
    }
    return {reference,owner,repositoryId:config.id};
  });
}

async function saveMedia(rawScope, rawMaterialKind, rawMaterialId, rawFilename, rawBase64, rawMimeType, options = {}) {
  const location = mediaLocation(rawScope, rawMaterialKind, rawMaterialId);
  const media = decodeMedia(rawFilename, rawBase64, rawMimeType);
  // Derivatives have a fixed path and format; clients cannot choose another owner's folder.
  const thumbnail = options.thumbnailBase64
    ? decodeMedia('thumbnail.webp', options.thumbnailBase64, 'image/webp') : null;
  if (thumbnail && thumbnail.buffer.length > 256 * 1024) throw new ContentRepositoryError('CONTENT_FILE_TOO_LARGE', 413);
  const config = configFromOptions(options);
  const reference = `${location.referencePrefix}${media.filename}`;
  return enqueueMutation(config, async () => {
    const data = await githubMutationRequest(
      config,
      `${location.directory}/${media.filename}`,
      'PUT',
      {
        message: `Add ${location.directory}/${media.filename} from ChemDisk Media Manager`,
        content: media.buffer.toString('base64'),
        branch: config.ref
      },
      { ...options, creating: true, fileExpected: false }
    );
    removeMediaReadCache(mediaReadCacheKey(config, location.directory, media.filename));
    let thumbnailSaved = false;
    if (thumbnail) {
      try {
        const saved = await githubMutationRequest(config, `${location.directory}/${thumbnailRelativePath(media.filename)}`, 'PUT', {
          message: `Add thumbnail for ${location.directory}/${media.filename}`,
          content: thumbnail.buffer.toString('base64'), branch: config.ref
        }, { ...options, creating: true, fileExpected: false });
        thumbnailSaved = SAFE_SHA.test(mutationResult(saved).sha);
        removeMediaReadCache(mediaReadCacheKey(config, location.directory, thumbnailRelativePath(media.filename)));
      } catch { /* The original is safely stored. Legacy/full-size fallback remains available. */ }
    }
    return {
      kind: 'media',
      scope: location.scope,
      materialKind: location.materialKind,
      materialId: location.materialId,
      repositoryId: config.id,
      repositoryLabel: config.label,
      filename: media.filename,
      createdAt: mediaCreatedAt(media.filename),
      reference,
      ref: reference,
      path: `${location.directory}/${media.filename}`,
      mimeType: media.mimeType,
      size: media.buffer.byteLength,
      created: true,
      thumbnailSaved,
      ...mutationResult(data)
    };
  });
}

async function saveMediaThumbnail(rawScope, rawMaterialKind, rawMaterialId, rawReference, rawSha, rawBase64, options = {}) {
  const location = mediaLocation(rawScope, rawMaterialKind, rawMaterialId);
  const reference = validateMediaReference(location, rawReference);
  const expectedSha = validateExpectedSha(rawSha, true);
  const thumbnail = decodeMedia('thumbnail.webp', rawBase64, 'image/webp');
  if (thumbnail.buffer.length > 256 * 1024) throw new ContentRepositoryError('CONTENT_FILE_TOO_LARGE', 413);
  const config = configFromOptions(options), filename = reference.slice(location.referencePrefix.length);
  if (mediaMimeType(filename) === 'image/svg+xml') throw new ContentRepositoryError('MEDIA_INVALID', 422);
  return enqueueMutation(config, async () => {
    const readEntry = async name => (await githubRequest(config, `${location.directory}/${name}`,
      { ...options, notFoundCode: 'CONTENT_FILE_NOT_FOUND' })).json();
    const checkOriginal = async () => {
      if ((await readEntry(filename)).sha !== expectedSha) throw new ContentRepositoryError('CONTENT_WRITE_CONFLICT', 409);
    };
    const derivative = thumbnailRelativePath(filename);
    const readThumbnail = async () => {
      try {
        const entry = await readEntry(derivative);
        if (!SAFE_SHA.test(entry?.sha || '') || (entry.type && entry.type !== 'file')) {
          throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID', 503);
        }
        return entry;
      } catch (error) {
        if (error.code === 'CONTENT_FILE_NOT_FOUND') return null;
        throw error;
      }
    };
    await checkOriginal();
    const previous = await readThumbnail();
    let created = false;
    if (!previous || previous.size === 0) {
      try {
        const saved = await githubMutationRequest(config, `${location.directory}/${derivative}`, 'PUT', {
          message: `Add thumbnail for ${location.directory}/${filename}`, content: thumbnail.buffer.toString('base64'),
          branch: config.ref, ...(previous ? { sha: previous.sha } : {})
        }, { ...options, creating: !previous, fileExpected: Boolean(previous) });
        if (!SAFE_SHA.test(mutationResult(saved).sha)) throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID', 503);
        created = true;
      } catch (error) {
        // Another instance may have created the file, or Git may have committed
        // before losing the response. Confirm both paths before reporting success.
        if (![409, 503, 504].includes(error.status)) throw error;
        const confirmed = await readThumbnail();
        if (!confirmed || confirmed.size === 0) throw error;
        await checkOriginal();
      }
    }
    removeMediaReadCache(mediaReadCacheKey(config, location.directory, derivative));
    return { kind: 'media_thumbnail', reference, repositoryId: config.id, hasThumbnail: true, thumbnailSaved: true, sha: expectedSha, created };
  });
}

async function readMedia(rawScope, rawMaterialKind, rawMaterialId, rawReference, options = {}) {
  const location = mediaLocation(rawScope, rawMaterialKind, rawMaterialId);
  const reference = validateMediaReference(location, rawReference);
  const config = configFromOptions(options);
  const originalFilename = reference.slice(location.referencePrefix.length);
  if (options.variant && options.variant !== 'thumbnail') throw new ContentRepositoryError('INVALID_MEDIA_REFERENCE', 400);
  const filename = options.variant === 'thumbnail' ? thumbnailRelativePath(originalFilename) : originalFilename;
  const cacheKey = mediaReadCacheKey(config, location.directory, filename);
  const cached = cachedMedia(cacheKey);
  // The revision is a cache validator only. Never use it to select another
  // branch or commit when fetching the original from the configured repository.
  if (cached && (!options.revision || cached.sha === options.revision)) {
    return {
      buffer: cached.buffer,
      mimeType: cached.mimeType,
      sha: cached.sha || '',
      reference,
      scope: location.scope,
      materialKind: location.materialKind,
      materialId: location.materialId,
      repositoryId: config.id
    };
  }
  let response;
  try {
    response = await githubRequest(config, `${location.directory}/${filename}`, {
      ...options, raw: true, notFoundCode: 'CONTENT_FILE_NOT_FOUND'
    });
  } catch (error) {
    if (options.variant !== 'thumbnail' || error.code !== 'CONTENT_FILE_NOT_FOUND') throw error;
  }
  const buffer = response ? await readResponseBytes(response, MAX_MEDIA_BYTES) : null;
  if (!buffer?.length && options.variant === 'thumbnail') {
    // A thumbnail can be created by another Function instance at any moment.
    const original = await readMedia(rawScope, rawMaterialKind, rawMaterialId, rawReference, { ...options, variant: '' });
    return { ...original, thumbnailFallback: true };
  }
  const mimeType = mediaMimeType(filename);
  if (!mimeType) throw new ContentRepositoryError('INVALID_MEDIA_REFERENCE', 400);
  const rawEtag = response.headers && typeof response.headers.get === 'function'
    ? response.headers.get('etag') || '' : '';
  const sha = rawEtag.replace(/^"|"$/g, '').trim();
  if (options.revision && config.provider === 'gitea' && sha !== options.revision) {
    throw new ContentRepositoryError('CONTENT_WRITE_CONFLICT', 409);
  }
  cacheMedia(cacheKey, buffer, mimeType, sha);
  return {
    buffer,
    mimeType,
    sha,
    reference,
    scope: location.scope,
    materialKind: location.materialKind,
    materialId: location.materialId,
    repositoryId: config.id
  };
}

async function deleteMedia(rawScope, rawMaterialKind, rawMaterialId, rawReference, rawSha, options = {}) {
  const location = mediaLocation(rawScope, rawMaterialKind, rawMaterialId);
  const reference = validateMediaReference(location, rawReference);
  const expectedSha = validateExpectedSha(rawSha, true);
  const config = configFromOptions(options);
  const filename = reference.slice(location.referencePrefix.length);
  return enqueueMutation(config, async () => {
    // Delete the derivative first: success must never leave an orphan thumbnail.
    // If the original deletion then fails, the intact original still serves as its preview.
    const derivativePath = `${location.directory}/${thumbnailRelativePath(filename)}`;
    let derivative = null;
    try {
      derivative = await (await githubRequest(config, derivativePath, { ...options, notFoundCode: 'CONTENT_FILE_NOT_FOUND' })).json();
    } catch (error) { if (error.code !== 'CONTENT_FILE_NOT_FOUND') throw error; }
    if (derivative) {
      if (typeof derivative.sha !== 'string') throw new ContentRepositoryError('CONTENT_REPOSITORY_RESPONSE_INVALID', 503);
      await githubMutationRequest(config, derivativePath, 'DELETE', {
        message: `Delete thumbnail for ${location.directory}/${filename}`, sha: derivative.sha, branch: config.ref
      }, { ...options, fileExpected: true });
    }
    removeMediaReadCache(mediaReadCacheKey(config, location.directory, thumbnailRelativePath(filename)));
    const data = await githubMutationRequest(
      config,
      `${location.directory}/${filename}`,
      'DELETE',
      {
        message: `Delete ${location.directory}/${filename} from ChemDisk Media Manager`,
        sha: expectedSha,
        branch: config.ref
      },
      { ...options, fileExpected: true }
    );
    removeMediaReadCache(mediaReadCacheKey(config, location.directory, filename));
    return {
      kind: 'media',
      deleted: true,
      scope: location.scope,
      materialKind: location.materialKind,
      materialId: location.materialId,
      repositoryId: config.id,
      repositoryLabel: config.label,
      filename,
      reference,
      ...mutationResult(data)
    };
  });
}

async function saveExamMedia(rawExamId, rawFilename, rawBase64, rawMimeType, options = {}) {
  try {
    const result = await saveMedia('local', 'exam', rawExamId, rawFilename, rawBase64, rawMimeType, options);
    return { ...result, kind: 'exam_media', examId: result.materialId };
  } catch (error) {
    if (error instanceof ContentRepositoryError && error.code === 'INVALID_MEDIA_REFERENCE') {
      throw new ContentRepositoryError('INVALID_EXAM_MEDIA_REFERENCE', error.status);
    }
    if (error instanceof ContentRepositoryError && ['MEDIA_INVALID', 'MEDIA_SVG_UNSAFE'].includes(error.code)) {
      throw new ContentRepositoryError('EXAM_MEDIA_INVALID', error.status);
    }
    throw error;
  }
}

async function readExamMedia(rawExamId, rawReference, options = {}) {
  try {
    const result = await readMedia('local', 'exam', rawExamId, rawReference, options);
    return { ...result, examId: result.materialId };
  } catch (error) {
    if (error instanceof ContentRepositoryError && error.code === 'INVALID_MEDIA_REFERENCE') {
      throw new ContentRepositoryError('INVALID_EXAM_MEDIA_REFERENCE', error.status);
    }
    throw error;
  }
}

function cleanString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function clearCache() {
  listCache.clear();
  mediaReadCache.clear();
  mediaReadCacheBytes = 0;
}

module.exports = {
  ContentRepositoryError,
  GITHUB_API_VERSION,
  decodeMediaUpload: decodeMedia,
  deleteAsset,
  deleteMedia,
  listAssetBundle,
  listAssets,
  listMedia,
  publicConfiguration,
  publicConfigurations,
  readAsset,
  readExamMedia,
  readLessonPdf,
  saveLessonPdf,
  readMedia,
  renameMedia,
  saveExamMedia,
  saveMedia,
  saveMediaThumbnail,
  repositoryConfig,
  repositoryConfigs,
  saveAsset,
  validateFilename,
  _test: {
    apiUrl,
    assetDefinition,
    clearCache,
    decodeUtf8,
    decodeExamMedia: decodeMedia,
    decodeMedia,
    extractJsonPrompt,
    mutationResult,
    normalizeMetadata,
    publicConfig,
    mediaLocation,
    mediaMimeType,
    repositoryPath,
    titleFromFilename,
    validateAssetContent,
    validateExpectedSha,
    validateTxtPrompt
  }
};
