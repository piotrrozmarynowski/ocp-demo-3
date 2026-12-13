# ocp-demo-3

Aplikacja demo do uruchomienia w openshift: frontend + backend + zasób dyskowy.

Prosta lista zakupów: dodawanie pozycji, odznaczanie jako kupione, usuwanie.

## Instalacja

```bash
git clone https://github.com/piotrrozmarynowski/ocp-demo-3.git
cd ocp-demo-3

oc new-project ocp-demo-3
oc apply -f k8s/

oc new-build --name=ocp-demo-3-backend --binary --strategy=docker
oc start-build ocp-demo-3-backend --from-dir=backend --follow

oc new-build --name=ocp-demo-3-frontend --binary --strategy=docker
oc start-build ocp-demo-3-frontend --from-dir=frontend --follow

oc get routes
```