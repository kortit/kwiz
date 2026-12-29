// Everything Kwiz needs in Azure. The owner applies it with tools/deploy.sh; GitHub only releases new versions.
param location string = 'francecentral'
param webLocation string = 'eastus2' // only hosts the static files' control; they are served worldwide. West Europe refuses new customers.
@description('Who may import questions: object id of the person deploying.')
param adminId string
@description('Public image to run, by digest, built by .github/workflows/main.yml. Empty: everything but the server.')
param image string = ''
@description('Public identifier of Kwiz at Google. Empty: no sign-in, so no public play.')
param googleClientId string = trim(loadTextContent('google-client-id'))
@description('Our own address for the page, linked to it by hand: see docs/architecture.md.')
param domain string = 'farmquiz.app'
@description('GitHub repository whose main branch may publish new versions, through its "production" environment. GitHub names it with the owner\'s and the repository\'s numeric ids, so a renamed or recreated repository with the same name is not trusted.')
param githubRepo string = 'kortit@71223585/kwiz@1503351623'
param budgetStart string = '${utcNow('yyyy-MM')}-01'

var id = uniqueString(resourceGroup().id)
var tags = { app: 'kwiz' }

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'kwiz-server'
  location: location
  tags: tags
}

resource cosmos 'Microsoft.DocumentDB/databaseAccounts@2024-11-15' = {
  name: 'kwiz-${id}'
  location: location
  tags: tags
  properties: {
    databaseAccountOfferType: 'Standard'
    locations: [{ locationName: location }]
    enableFreeTier: true
    disableLocalAuth: true // no keys: identities only
    minimalTlsVersion: 'Tls12'
    capacity: { totalThroughputLimit: 1000 } // refuses anything beyond the free amount
  }
  resource db 'sqlDatabases' = {
    name: 'kwiz'
    properties: { resource: { id: 'kwiz' }, options: { throughput: 1000 } }
    resource questions 'containers' = {
      name: 'questions'
      properties: {
        resource: {
          id: 'questions'
          partitionKey: { paths: ['/id'], kind: 'Hash' }
          indexingPolicy: {
            includedPaths: [{ path: '/slots/[]/?' }, { path: '/rnd/?' }, { path: '/hidden/?' }]
            excludedPaths: [{ path: '/*' }]
          }
        }
      }
    }
    resource rooms 'containers' = {
      name: 'rooms'
      properties: {
        resource: {
          id: 'rooms'
          partitionKey: { paths: ['/id'], kind: 'Hash' }
          defaultTtl: -1
          indexingPolicy: { includedPaths: [], excludedPaths: [{ path: '/*' }] }
        }
      }
    }
    resource byId 'containers' = [for name in ['players', 'sessions']: {
      name: name
      properties: {
        resource: {
          id: name
          partitionKey: { paths: ['/id'], kind: 'Hash' }
          defaultTtl: -1 // sessions carry their own end date, players have none
          indexingPolicy: { includedPaths: [], excludedPaths: [{ path: '/*' }] }
        }
      }
    }]
    resource feedback 'containers' = {
      name: 'feedback'
      properties: { resource: { id: 'feedback', partitionKey: { paths: ['/questionId'], kind: 'Hash' } } }
    }
  }
  // Built-in "Cosmos DB data contributor": read and write documents, nothing else.
  resource roles 'sqlRoleAssignments' = [for who in ['server', 'admin']: {
    name: guid(cosmos.id, who)
    properties: {
      roleDefinitionId: '${cosmos.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002'
      principalId: who == 'server' ? identity.properties.principalId : adminId
      scope: cosmos.id
    }
  }]
}

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'kwiz-logs'
  location: location
  tags: tags
  properties: { sku: { name: 'PerGB2018' }, retentionInDays: 30, workspaceCapping: { dailyQuotaGb: json('0.1') } }
}

resource site 'Microsoft.Web/staticSites@2023-12-01' = {
  name: 'kwiz'
  location: webLocation
  tags: tags
  sku: { name: 'Free', tier: 'Free' }
  properties: {}
}

resource env 'Microsoft.App/managedEnvironments@2026-03-02-preview' = {
  name: 'kwiz'
  location: location
  tags: tags
  properties: {
    environmentMode: 'Express' // wakes in about 6 s, against about 19 s for a standard one
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: { customerId: logs.properties.customerId, sharedKey: logs.listKeys().primarySharedKey }
    }
  }
}

resource app 'Microsoft.App/containerApps@2026-03-02-preview' = if (!empty(image)) {
  name: 'kwiz-server'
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
          { name: 'AZURE_CLIENT_ID', value: identity.properties.clientId }
          { name: 'GOOGLE_CLIENT_ID', value: googleClientId }
          { name: 'ALLOWED_ORIGINS', value: 'https://${site.properties.defaultHostname},https://${domain}' }
        ]
      }]
      scale: { minReplicas: 0, maxReplicas: 1 } // rooms live in memory: never more than one copy
    }
  }
}

// GitHub publishes new versions as this identity. There is no password: Azure trusts GitHub's word that the request
// comes from this repository's "production" environment, which only the main branch may use.
// It can change the server's image and the page, and nothing else: no data, no settings elsewhere, no rights to hand out.
resource deployer 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'kwiz-deploy'
  location: location
  tags: tags
  resource github 'federatedIdentityCredentials' = {
    name: 'github-production'
    properties: {
      issuer: 'https://token.actions.githubusercontent.com'
      subject: 'repo:${githubRepo}:environment:production'
      audiences: ['api://AzureADTokenExchange']
    }
  }
}

// Built-in "Container Apps Contributor": change the server app. On the environment, it only lets the app stay in it.
var appsRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '358470bc-b998-42bd-ab17-a7e34c199c0f')

resource deployApp 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(image)) {
  name: guid(app.id, deployer.id, 'apps')
  scope: app
  properties: { roleDefinitionId: appsRole, principalId: deployer.properties.principalId, principalType: 'ServicePrincipal' }
}

resource deployEnv 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(env.id, deployer.id, 'apps')
  scope: env
  properties: { roleDefinitionId: appsRole, principalId: deployer.properties.principalId, principalType: 'ServicePrincipal' }
}

// The built-in roles for the page also allow deleting it or changing its domain. This one only fetches the publishing key.
resource pageRole 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(resourceGroup().id, 'kwiz-page-publisher')
  properties: {
    roleName: 'Kwiz page publisher (${resourceGroup().name})'
    description: 'Reads the Kwiz static site and its publishing key.'
    type: 'customRole'
    assignableScopes: [resourceGroup().id]
    permissions: [{ actions: ['Microsoft.Web/staticSites/read', 'Microsoft.Web/staticSites/listsecrets/action'] }]
  }
}

resource deploySite 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(site.id, deployer.id, 'page')
  scope: site
  properties: { roleDefinitionId: pageRole.id, principalId: deployer.properties.principalId, principalType: 'ServicePrincipal' }
}

// Warns the subscription's owner by email. It does not stop anything by itself.
resource budget 'Microsoft.Consumption/budgets@2023-11-01' = {
  name: 'kwiz'
  properties: {
    category: 'Cost'
    amount: 15
    timeGrain: 'Monthly'
    timePeriod: { startDate: budgetStart }
    notifications: {
      half: { enabled: true, operator: 'GreaterThan', threshold: 50, contactEmails: [], contactRoles: ['Owner'] }
      forecast: { enabled: true, operator: 'GreaterThan', threshold: 100, thresholdType: 'Forecasted', contactEmails: [], contactRoles: ['Owner'] }
    }
  }
}

output deployer string = deployer.properties.clientId
output cosmos string = cosmos.properties.documentEndpoint
output site string = 'https://${site.properties.defaultHostname}'
output server string = empty(image) ? '' : 'https://${app!.properties.configuration.ingress.fqdn}'
