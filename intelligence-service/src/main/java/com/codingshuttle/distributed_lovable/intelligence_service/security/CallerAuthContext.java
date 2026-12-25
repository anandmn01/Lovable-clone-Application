package com.codingshuttle.distributed_lovable.intelligence_service.security;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.function.Supplier;

/**
 * Propagates caller authentication onto non-servlet threads (such as Reactor or Spring AI tool workers)
 * and restores the thread's security context afterward to avoid leaking credentials across pooled threads.
 */
public final class CallerAuthContext {

    public static final String CONTEXT_KEY = "callerAuth";

    private CallerAuthContext() {
    }

    public static <T> T runWithAuthentication(Authentication callerAuthentication, Supplier<T> action) {
        Authentication previousAuth = SecurityContextHolder.getContext().getAuthentication();
        boolean appliedCallerAuth = false;
        if (previousAuth == null && callerAuthentication != null) {
            SecurityContextHolder.getContext().setAuthentication(callerAuthentication);
            appliedCallerAuth = true;
        }

        try {
            return action.get();
        } finally {
            if (appliedCallerAuth) {
                SecurityContextHolder.clearContext();
            }
        }
    }
}
