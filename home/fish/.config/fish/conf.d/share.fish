function share
  if test (count $argv) -ne 1; or not test -f "$argv[1]"
    echo "Usage: share <file>" >&2
    return 1
  end

  if not set -q SHARE_SECRET
    echo "SHARE_SECRET is not set" >&2
    return 1
  end

  set -l file "$argv[1]"
  set -l name (string escape --style=url (path basename "$file"))
  curl --fail-with-body \
    --request POST \
    --header "Share-Secret: $SHARE_SECRET" \
    --header "Share-Filename: $name" \
    --data-binary "@$file" \
    https://share.blair.nz/
end
