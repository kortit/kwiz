// Everything Kwiz needs in Azure. Deploy with tools/deploy.sh.
param location string = 'francecentral'
param webLocation string = 'eastus2' // only hosts the static files' control; they are served worldwide. West Europe refuses new customers.
@description('Who may import questions: object id of the person deploying.')
param adminId string
@description('Image tag to run. Empty on the very first deployment, before any image exists.')
param tag string = ''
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

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: 'kwiz${id}'
  location: location
  tags: tags
  sku: { name: 'Basic' }
  properties: { adminUserEnabled: false }
}
resource pull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: registry
  name: guid(registry.id, 'pull')
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
  }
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

resource app 'Microsoft.App/containerApps@2026-03-02-preview' = if (!empty(tag)) {
  name: 'kwiz-server'
  location: location
  tags: tags
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${identity.id}': {} } }
  dependsOn: [pull]
  properties: {
    environmentId: env.id
    configuration: {
      ingress: { external: true, targetPort: 8080, transport: 'auto' }
      registries: [{ server: registry.properties.loginServer, identity: identity.id }]
    }
    template: {
      containers: [{
        name: 'server'
        image: '${registry.properties.loginServer}/kwiz-server:${tag}'
        resources: { cpu: json('0.25'), memory: '0.5Gi' }
        env: [
          { name: 'COSMOS_ENDPOINT', value: cosmos.properties.documentEndpoint }
          { name: 'AZURE_CLIENT_ID', value: identity.properties.clientId }
          { name: 'ALLOWED_ORIGINS', value: 'https://${site.properties.defaultHostname}' }
        ]
      }]
      scale: { minReplicas: 0, maxReplicas: 1 } // rooms live in memory: never more than one copy
    }
  }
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

output registry string = registry.name
output cosmos string = cosmos.properties.documentEndpoint
output site string = 'https://${site.properties.defaultHostname}'
output server string = empty(tag) ? '' : 'https://${app!.properties.configuration.ingress.fqdn}'
