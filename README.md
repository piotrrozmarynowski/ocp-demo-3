# ocp-demo-3

Aplikacja demo do uruchomienia w openshift: aplikacja (GUI + API w jednym podzie) + baza PostgreSQL w osobnym podzie z zasobem dyskowym.

Prosta lista zakupów: dodawanie pozycji, odznaczanie jako kupione, usuwanie.

## Instalacja

```bash
git clone https://github.com/piotrrozmarynowski/ocp-demo-3.git
cd ocp-demo-3

oc new-project ocp-demo-3
oc apply -f k8s/

oc new-build --name=ocp-demo-3-app --binary --strategy=docker
oc start-build ocp-demo-3-app --from-dir=app --follow

oc get route ocp-demo-3-app
```

