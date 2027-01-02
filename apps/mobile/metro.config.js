const { getDefaultConfig } = require('expo/metro-config')
const config = getDefaultConfig(__dirname)
// Resolve hoisted native packages to the same React runtime as the Expo SDK.
config.resolver.resolveRequest = (context, name, platform) => {
  if (name === 'react' || name.startsWith('react/')) {
    return context.resolveRequest(
      { ...context, originModulePath: require.resolve('./index.ts') },
      name,
      platform,
    )
  }
  return context.resolveRequest(context, name, platform)
}
module.exports = config
