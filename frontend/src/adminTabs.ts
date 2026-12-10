import { createElement, type ReactElement } from "react";
import { NavLink } from "react-router-dom";

export interface AdminTab {
    readonly label: string;
    readonly path: string;
    render(): ReactElement;
}

abstract class AdminRouteTab implements AdminTab {
    abstract readonly label: string;
    abstract readonly path: string;
    protected ariaLabel?: string;

    render(): ReactElement {
        return createElement(NavLink, {
            to: this.path,
            "aria-label": this.ariaLabel,
            key: this.path,
        }, this.label);
    }
}

export class DashboardTab extends AdminRouteTab {
    readonly label = "Dashboard";
    readonly path = "/dashboard";
}

export class BookingsTab extends AdminRouteTab {
    readonly label = "Bookings";
    readonly path = "/bookings";
}

export class PropertySettingsTab extends AdminRouteTab {
    readonly label = "Property settings";
    readonly path = "/hotels";
}

export class RestaurantsTab extends AdminRouteTab {
    readonly label = "Restaurants";
    readonly path = "/restaurants";
}

export class RoomsTab extends AdminRouteTab {
    readonly label = "Rooms";
    readonly path = "/rooms";
}

export class TablesTab extends AdminRouteTab {
    readonly label = "Tables";
    readonly path = "/tables";
}

export class AmenitiesTab extends AdminRouteTab {
    readonly label = "Amenities";
    readonly path = "/amenities";
}

export class UsersAndStaffAssignmentsTab extends AdminRouteTab {
    readonly label = "Users & Staff Assignments";
    readonly path = "/users";
}

export class SupportTab extends AdminRouteTab {
    readonly label = "Support";
    readonly path = "/support-inbox";
}

export class ReportsTab extends AdminRouteTab {
    readonly label = "Reports";
    readonly path = "/reports";
}

/** A navbar dropdown; AdminLayout renders it with AdminNavDropdown. */
export class AdminTabGroup {
    readonly label: string;
    readonly tabs: readonly AdminTab[];
    readonly path: string;

    constructor(label: string, tabs: readonly AdminTab[]) {
        this.label = label;
        this.tabs = tabs;
        this.path = tabs[0]?.path ?? "";
    }
}

export const propertyTabGroup = new AdminTabGroup("Property", [
    new PropertySettingsTab(),
    new RestaurantsTab(),
    new RoomsTab(),
    new TablesTab(),
]);

export const adminTabs: (AdminTab | AdminTabGroup)[] = [
    new DashboardTab(),
    new BookingsTab(),
    propertyTabGroup,
    new AmenitiesTab(),
    new UsersAndStaffAssignmentsTab(),
    new SupportTab(),
    new ReportsTab(),
];
