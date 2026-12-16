# Wiki generator

The [wiki](https://github.com/dan-snelson/lungan-app/wiki) is generated from the app's in-app Help (`Lungan/App/HelpView.swift` in the app repository, checked out next to this one as `../Lungan`). Do not edit it on GitHub.

Run from the repository root:

```sh
node --test scripts/wiki/          # test the generator
node scripts/wiki/generate.mjs     # regenerate wiki/ from HelpView.swift
scripts/wiki/publish.sh            # regenerate and push to the wiki
```

The wiki is English only.
