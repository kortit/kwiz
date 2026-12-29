// A second Kwiz to try ideas on, beside the real one: its own page, server and identities. The owner applies it with
// `bash tools/deploy.sh staging`; the "staging" branch then releases to it. It only adds to what main.bicep made.
param location string = 'francecentral'
param webLocation string = 'eastus2'
@description('Public image to run, by digest, built by .github/workflows/main.yml.')
param image string
@description('Public identifier of Kwiz at Google. Google must also accept the staging address.')
param googleClientId string = trim(loadTextContent('google-client-id'))
@description('Our own address for the staging page, linked to it by hand: see docs/architecture.md.')
param domain string = 'staging.farmquiz.app'
@description('Same as in main.bicep. Only the "staging" environment is trusted here.')
param githubRepo string = 'kortit@71223585/kwiz@1503351623'

var tags = { app: 'kwiz', env: 'staging' }
var prefix = 'staging-'

// Shared with the real Kwiz, and left as they are.
resource cosmos 'Microsoft.DocumentDB/databaseAccounts@2024-11-15' existing = {
  name: 'kwiz-${uniqueString(resourceGroup().id)}'
  resource db 'sqlDatabases' existing = { name: 'kwiz' }
}
resource env 'Microsoft.App/managedEnvironments@2026-03-02-preview' existing = { name: 'kwiz' }
resource pageRole 'Microsoft.Authorization/roleDefinitions@2022-04-01' existing = {
  name: guid(resourceGroup().id, 'kwiz-page-publisher')
}

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'kwiz-server-staging'
  location: location
  tags: tags
}

// Staging writes in its own containers. They share the database's free 1,000 RU/s with the real Kwiz.
resource byId 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-11-15' = [for name in ['rooms', 'players', 'sessions']: {
  parent: cosmos::db
  name: '${prefix}${name}'
  properties: {
    resource: {
      id: '${prefix}${name}'
      partitionKey: { paths: ['/id'], kind: 'Hash' }
      defaultTtl: -1
      indexingPolicy: { includedPaths: [], excludedPaths: [{ path: '/*' }] }
    }
  }
}]
resource feedback 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-11-15' = {
  parent: cosmos::db
  name: '${prefix}feedback'
  properties: { resource: { id: '${prefix}feedback', partitionKey: { paths: ['/questionId'], kind: 'Hash' } } }
}

// "Cosmos DB data contributor" (…02) on staging's containers, "data reader" (…01) on the questions.
// So staging can't change the questions, and can't even read the real players, sessions or rooms.
resource data 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-11-15' = [for x in [
  { box: '${prefix}rooms', role: '2' }
  { box: '${prefix}players', role: '2' }
  { box: '${prefix}sessions', role: '2' }
  { box: '${prefix}feedback', role: '2' }
  { box: 'questions', role: '1' }
]: {
  parent: cosmos
  name: guid(cosmos.id, 'staging', x.box)
  properties: {
    roleDefinitionId: '${cosmos.id}/sqlRoleDefinitions/00000000-0000-0000-0000-00000000000${x.role}'
    principalId: identity.properties.principalId
    scope: '${cosmos.id}/dbs/kwiz/colls/${x.box}'
  }
  dependsOn: [byId, feedback]
}]

resource site 'Microsoft.Web/staticSites@2023-12-01' = {
  name: 'kwiz-staging'
  location: webLocation
  tags: tags
  sku: { name: 'Free', tier: 'Free' }
  properties: {}
}

resource app 'Microsoft.App/containerApps@2026-03-02-preview' = {
  name: 'kwiz-server-staging'
  location: location
  tags: tags
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${identity.id}': {} } }
  properties: {
    environmentId: env.id
    configuration: {
      ingress: { external: true, targetPort: 8080, transport: 'auto' }
    }
    template: {
      containers: [{
        name: 'server'
        image: image
        resources: { cpu: json('0.25'), memory: '0.5Gi' }
        env: [
          { name: 'COSMOS_ENDPOINT', value: cosmos.properties.documentEndpoint }
          { name: 'COSMOS_PREFIX', value: prefix }
          { name: 'AZURE_CLIENT_ID', value: identity.properties.clientId }
          { name: 'GOOGLE_CLIENT_ID', value: googleClientId }
          { name: 'ALLOWED_ORIGINS', value: 'https://${site.properties.defaultHostname},https://${domain}' }
        ]
      }]
      scale: { minReplicas: 0, maxReplicas: 1 } // rooms live in memory: never more than one copy
    }
  }
  dependsOn: [data]
}

// What GitHub signs in as for the "staging" branch. It has no rights on the real server or page.
resource deployer 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'kwiz-deploy-staging'
  location: location
  tags: tags
  resource github 'federatedIdentityCredentials' = {
    name: 'github-staging'
    properties: {
      issuer: 'https://token.actions.githubusercontent.com'
      subject: 'repo:${githubRepo}:environment:staging'
      audiences: ['api://AzureADTokenExchange']
    }
  }
}

// Built-in "Container Apps Contributor": change the staging server. On the environment, it only lets it stay there.
var appsRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '358470bc-b998-42bd-ab17-a7e34c199c0f')

resource deployApp 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(app.id, deployer.id, 'apps')
  scope: app
  properties: { roleDefinitionId: appsRole, principalId: deployer.properties.principalId, principalType: 'ServicePrincipal' }
}

resource deployEnv 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(env.id, deployer.id, 'apps')
  scope: env
  properties: { roleDefinitionId: appsRole, principalId: deployer.properties.principalId, principalType: 'ServicePrincipal' }
}

resource deploySite 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(site.id, deployer.id, 'page')
  scope: site
  properties: { roleDefinitionId: pageRole.id, principalId: deployer.properties.principalId, principalType: 'ServicePrincipal' }
}

output deployer string = deployer.properties.clientId
output site string = 'https://${site.properties.defaultHostname}'
output server string = 'https://${app.properties.configuration.ingress.fqdn}'
