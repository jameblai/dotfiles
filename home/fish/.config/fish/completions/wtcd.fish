complete -c wtcd -f -a "(wt ls --json 2>/dev/null | jq -r '.[] | \"\\(.dir)\\t\\(.branch // \"detached\")\"')"
