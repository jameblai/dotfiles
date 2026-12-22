function wtcd -d "cd into a worktree of the current .bare root (root when no dir)"
    set -l target (wt path $argv)
    or return
    cd $target
end
