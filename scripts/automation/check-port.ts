import type * as Host from "./contracts/v1/ports";
import type * as Product from "../../src/contracts/ports";

type HostPorts = [Host.MembersPort, Host.LinkReviewPort];
type ProductPorts = [Product.MembersPort, Product.LinkReviewPort];

export const acceptHost = (ports: HostPorts): ProductPorts => ports;
export const acceptProduct = (ports: ProductPorts): HostPorts => ports;
