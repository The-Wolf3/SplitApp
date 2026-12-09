# Data layer contract

The UI only talks to the object returned by `loadBackend()` in `index.js`. Any backend
(local, Firebase, a future home-server REST/WebSocket API) must implement this shape.
All amounts are integer cents. All `watch*` functions call back immediately with current
data and again on every change, and return an unsubscribe function.

```
capabilities: { multiUser: boolean, signInMethods: string[] }   // e.g. ['google','password']

// auth
onAuth(cb: (user|null) => void) -> unsubscribe     // user = { uid, name, email }
signIn(method, { email, password, create }?) -> Promise
signOut() -> Promise

// groups
watchGroups(cb: (Group[]) => void) -> unsubscribe   // groups the current user belongs to
watchGroup(groupId, cb: (Group|null) => void) -> unsubscribe
createGroup({ name, currency, members:[{id,name}] }) -> Promise<groupId>
updateGroup(groupId, patch) -> Promise
deleteGroup(groupId) -> Promise

// entries (expenses and payments)
watchEntries(groupId, cb: (Entry[]) => void) -> unsubscribe
addEntry(groupId, entry) -> Promise<entryId>
updateEntry(groupId, entryId, patch) -> Promise
deleteEntry(groupId, entryId) -> Promise              // soft delete: sets deleted=true

// invites (only when capabilities.multiUser)
previewInvite(code) -> Promise<{ groupId, groupName, members:[{id,name,claimed}] } | null>
joinGroup(code, { memberId?: string, name?: string }) -> Promise<groupId>

// portability
exportAll() -> Promise<{ version, groups:[Group & { entries: Entry[] }] }>
importAll(data) -> Promise<number>   // number of groups imported (as new groups)
```

## Shapes

```
Group  { id, name, currency, simplify, members:[{ id, name, uid? }], memberUids:[uid],
         inviteCode, createdBy, createdAt, updatedAt }
Entry  { id, kind:'expense'|'payment', description, category, amount, date:'YYYY-MM-DD',
         paidBy:{ memberId: cents }, split:{ type:'equal'|'exact'|'percent'|'shares',
         values:{ memberId: number|boolean } }, notes, createdBy, createdAt, updatedAt, deleted }
```

A member is a person in the group; `uid` links them to a signed-in account. Members can be
added by name before they have an account and claimed later via the invite code.
