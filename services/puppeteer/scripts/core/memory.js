// Container-wide memory usage. Chrome runs in child processes, so Node's heap size
// says almost nothing about how close the container is to its limit.

const fs = require('fs');

const CGROUP_V2_USAGE = '/sys/fs/cgroup/memory.current';
const CGROUP_V2_LIMIT = '/sys/fs/cgroup/memory.max';
const CGROUP_V1_USAGE = '/sys/fs/cgroup/memory/memory.usage_in_bytes';
const CGROUP_V1_LIMIT = '/sys/fs/cgroup/memory/memory.limit_in_bytes';
const BYTES_PER_MB = 1024 * 1024;
const LIMIT_SAFETY_FACTOR = 0.85;

const readNumber = (path) => {
  try {
    const value = parseInt(fs.readFileSync(path, 'utf8').trim(), 10);
    return Number.isFinite(value) ? value : null;
  } catch (error) {
    return null;
  }
};

const getUsageMB = () => {
  const bytes = readNumber(CGROUP_V2_USAGE) ?? readNumber(CGROUP_V1_USAGE) ?? process.memoryUsage().rss;
  return Math.round(bytes / BYTES_PER_MB);
};

// Returns the container's memory limit in MB, or null when it is unlimited (or unreadable)
const getContainerLimitMB = () => {
  const bytes = readNumber(CGROUP_V2_LIMIT) ?? readNumber(CGROUP_V1_LIMIT);
  const isUnlimited = bytes === null || bytes >= Number.MAX_SAFE_INTEGER / 2 || bytes > 1024 * 1024 * BYTES_PER_MB;
  return isUnlimited ? null : Math.round(bytes / BYTES_PER_MB);
};

const getEffectiveLimitMB = (profileLimitMB) => {
  const containerLimitMB = getContainerLimitMB();
  if (containerLimitMB === null) return profileLimitMB;
  return Math.min(profileLimitMB, Math.round(containerLimitMB * LIMIT_SAFETY_FACTOR));
};

module.exports = { getUsageMB, getEffectiveLimitMB };
